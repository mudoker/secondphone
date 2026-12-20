package agent

import (
	"io"
	"log/slog"
	"os"
	"runtime"

	"github.com/henrygd/beszel"
	"github.com/henrygd/beszel/agent/battery"
	"github.com/henrygd/beszel/agent/btrfs"
	"github.com/henrygd/beszel/agent/telemetry"
	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/agent/wifi"
	"github.com/henrygd/beszel/agent/zfs"
	"github.com/henrygd/beszel/internal/entities/container"
	"github.com/henrygd/beszel/internal/entities/system"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"
)

// Sets initial / non-changing values about the host system
func (a *Agent) refreshSystemDetails() {
	a.systemInfo.AgentVersion = beszel.Version

	// get host info from Docker if available and appropriate for this OS strategy
	var hostInfo container.HostInfo
	tc := a.telemetryCollector()

	if a.dockerManager != nil {
		a.systemDetails.Podman = a.dockerManager.IsPodman()
		// Docker's host info describes the machine its daemon runs on. On macOS and
		// Windows that is a Linux VM, so its CPU and memory totals are not this host's.
		if tc.UseDockerHostInfo() {
			hostInfo, _ = a.dockerManager.GetHostInfo()
		}
	}

	a.systemDetails.Hostname, _ = os.Hostname()
	if arch, err := host.KernelArch(); err == nil {
		a.systemDetails.Arch = arch
	} else {
		a.systemDetails.Arch = runtime.GOARCH
	}

	cpuInfo, _ := cpu.Info()
	resolved := tc.ResolveHostDetails(telemetry.HostDetailInput{
		DockerHostInfo: hostInfo,
		CPUInfo:        cpuInfo,
		GoArch:         runtime.GOARCH,
	})
	a.systemDetails.Os = resolved.OS
	a.systemDetails.OsName = resolved.OSName
	a.systemDetails.Kernel = resolved.Kernel
	a.systemDetails.CpuModel = resolved.CPUModel
	a.systemDetails.Sockets = resolved.Sockets
	// cores / threads
	cores, _ := cpu.Counts(false)
	threads := hostInfo.NCPU
	if threads == 0 {
		threads, _ = cpu.Counts(true)
	}
	// Container cpusets describe assigned logical CPUs; Docker may report a stale count.
	if count := containerCpuCount(a.forceUseCgroup); count > 0 {
		threads = count
	}
	// in lxc, logical cores reflects container limits, so use that as cores if lower
	if threads > 0 && threads < cores {
		cores = threads
	}
	a.systemDetails.Cores = cores
	a.systemDetails.Threads = threads

	// total memory
	a.systemDetails.MemoryTotal = hostInfo.MemTotal
	hostMemoryTotal := hostInfo.MemTotal
	if v, err := memoryVirtualMemory(); err == nil {
		hostMemoryTotal = v.Total
		if a.systemDetails.MemoryTotal == 0 {
			a.systemDetails.MemoryTotal = v.Total
		}
	}
	if metrics, ok := containerMemoryMetrics(hostMemoryTotal, a.forceUseCgroup); ok {
		a.systemDetails.MemoryTotal = metrics.Total
	}

	// zfs
	if _, err := zfs.ARCSize(); err != nil {
		slog.Debug("Not monitoring ZFS ARC", "err", err)
	} else {
		a.zfs = true
	}
}

// attachSystemDetails returns details only for fresh default-interval responses.
func (a *Agent) attachSystemDetails(data *system.CombinedData, cacheTimeMs uint16, includeRequested bool) *system.CombinedData {
	if cacheTimeMs != defaultDataCacheTimeMs || (!includeRequested && !a.detailsDirty) {
		return data
	}

	// copy data to avoid adding details to the original cached struct
	response := *data
	response.Details = &a.systemDetails
	a.detailsDirty = false
	return &response
}

// updateSystemDetails applies a mutation to the static details payload and marks
// it for inclusion on the next fresh default-interval response.
func (a *Agent) updateSystemDetails(updateFunc func(details *system.Details)) {
	updateFunc(&a.systemDetails)
	a.detailsDirty = true
}

// Returns current info, stats about the host system
func (a *Agent) getSystemStats(cacheTimeMs uint16) system.Stats {
	var systemStats system.Stats

	// battery
	if batteries, err := battery.GetBatteryStats(); err == nil {
		systemStats.Batteries = make(map[string]uint8, len(batteries))
		for _, device := range batteries {
			systemStats.Batteries[device.Name] = device.Percent
		}
		if primary, ok := battery.Primary(batteries); ok {
			systemStats.Battery = [2]uint8{primary.Percent, primary.State}
		}
	}

	// cpu metrics
	cpuMetrics, err := getCpuMetrics(cacheTimeMs, a.forceUseCgroup)
	if err == nil {
		systemStats.Cpu = utils.TwoDecimals(cpuMetrics.Total)
		systemStats.CpuBreakdown = []float64{
			utils.TwoDecimals(cpuMetrics.User),
			utils.TwoDecimals(cpuMetrics.System),
			utils.TwoDecimals(cpuMetrics.Iowait),
			utils.TwoDecimals(cpuMetrics.Steal),
			utils.TwoDecimals(cpuMetrics.Idle),
			utils.TwoDecimals(cpuMetrics.Irq),
			utils.TwoDecimals(cpuMetrics.Softirq),
			utils.TwoDecimals(cpuMetrics.Nice),
		}
	} else {
		slog.Error("Error getting cpu metrics", "err", err)
	}

	// per-core cpu usage. Skipped when the total comes from cgroup accounting:
	// per-core /proc/stat counters there describe shared host cores, not the
	// guest, and would contradict the total.
	if !cpuMetrics.fromCgroup {
		if perCoreUsage, err := getPerCoreCpuUsage(cacheTimeMs); err == nil {
			systemStats.CpuCoresUsage = perCoreUsage
		}
	}

	// load average (delegated to OS strategy; Windows computes EWMA from CPU% and threads)
	if avg, err := a.telemetryCollector().CollectLoadAvg(systemStats.Cpu, a.systemDetails.Threads); err == nil {
		systemStats.LoadAvg = avg
		slog.Debug("Load average", "5m", avg[1], "15m", avg[2])
	} else {
		slog.Error("Error getting load average", "err", err)
	}

	// memory
	a.updateMemoryStats(&systemStats)

	// disk usage
	a.updateDiskUsage(&systemStats)

	// disk i/o (cache-aware per interval)
	a.updateDiskIo(cacheTimeMs, &systemStats)

	// storage pool stats
	a.storagePoolManager.Update(&systemStats)
	a.storagePoolManager.markDuplicateCharts(&systemStats, a.fsStats, btrfs.MountID)

	// network stats (per cache interval)
	a.updateNetworkStats(cacheTimeMs, &systemStats)

	// tcp connection counts by state
	a.updateTcpConnections(cacheTimeMs, &systemStats)

	// temperatures
	// TODO: maybe refactor to methods on systemStats
	a.updateTemperatures(&systemStats)

	// fan speeds (Linux sysfs hwmon, Windows LHM)
	a.updateFans(&systemStats)

	// GPU data
	if a.gpuManager != nil {
		// reset high gpu percent
		a.systemInfo.GpuPct = 0
		// get current GPU data
		if gpuData := a.gpuManager.GetCurrentData(cacheTimeMs); len(gpuData) > 0 {
			systemStats.GPUData = gpuData

			// add temperatures
			if systemStats.Temperatures == nil {
				systemStats.Temperatures = make(map[string]float64, len(gpuData))
			}
			highestTemp := 0.0
			for _, gpu := range gpuData {
				if gpu.Temperature > 0 {
					systemStats.Temperatures[gpu.Name] = gpu.Temperature
					if a.sensorConfig.primarySensor == gpu.Name {
						a.systemInfo.DashboardTemp = gpu.Temperature
					}
					if gpu.Temperature > highestTemp {
						highestTemp = gpu.Temperature
					}
				}
				// update high gpu percent for dashboard
				a.systemInfo.GpuPct = max(a.systemInfo.GpuPct, gpu.Usage)
			}
			// use highest temp for dashboard temp if dashboard temp is unset
			if a.systemInfo.DashboardTemp == 0 {
				a.systemInfo.DashboardTemp = highestTemp
			}
		}
	}

	// Wi-Fi collection spawns a process on macOS and dumps the BSS cache on
	// Linux, so only refresh on the default interval. Real-time requests reuse
	// the last snapshot.
	if cacheTimeMs == defaultDataCacheTimeMs {
		a.systemInfo.WiFi = wifi.Collect()
	}
	systemStats.WiFi = wifi.Signals(a.systemInfo.WiFi)

	// update system info
	a.systemInfo.Cpu = systemStats.Cpu
	a.systemInfo.LoadAvg = systemStats.LoadAvg
	a.systemInfo.MemPct = systemStats.MemPct
	a.systemInfo.DiskPct = systemStats.DiskPct
	a.systemInfo.Battery = systemStats.Battery
	a.systemInfo.Uptime, _ = getUptime()
	a.systemInfo.BandwidthBytes = systemStats.Bandwidth[0] + systemStats.Bandwidth[1]
	a.systemInfo.Threads = a.systemDetails.Threads

	return systemStats
}

// cpuSockets delegates physical CPU socket counting to the active OS strategy.
func cpuSockets(info []cpu.InfoStat) int {
	return telemetry.NewStrategyForOS(runtime.GOOS).ResolveHostDetails(telemetry.HostDetailInput{
		CPUInfo: info,
		GoArch:  runtime.GOARCH,
	}).Sockets
}

// parseCpuModel delegates /proc/cpuinfo model fallback parsing to the telemetry package.
func parseCpuModel(r io.Reader) string {
	return telemetry.ParseCPUModel(r)
}

// getCpuModelFromCpuinfo delegates /proc/cpuinfo model lookup to the telemetry package.
func getCpuModelFromCpuinfo() string {
	file, err := os.Open("/proc/cpuinfo")
	if err != nil {
		return ""
	}
	defer file.Close()
	return telemetry.ParseCPUModel(file)
}

// calculateHostMemoryUsage derives counters defensively because /proc/meminfo may
// change while gopsutil reads it. Invalid unsigned subtractions saturate at zero.
func calculateHostMemoryUsage(v *mem.VirtualMemoryStat, htop bool) (used, cacheBuff, swapUsed uint64) {
	used = v.Used
	if used > v.Total {
		used = saturatingSub(v.Total, v.Available)
	}

	// gopsutil automatically adds SReclaimable to Cached.
	cacheBuff = min(v.Cached, v.Total)
	cacheBuff += min(v.Buffers, v.Total-cacheBuff)
	cacheBuff = saturatingSub(cacheBuff, min(v.Shared, v.Total))
	if v.Cached == 0 && v.Buffers == 0 {
		cacheBuff = saturatingSub(v.Total, v.Free, used)
	}
	if htop {
		used = saturatingSub(v.Total, v.Free, cacheBuff)
	}
	// Cached swap pages still occupy swap slots and are included in `free`'s used value.
	return used, cacheBuff, saturatingSub(v.SwapTotal, v.SwapFree)
}

// saturatingSub subtracts each value, returning zero on underflow.
func saturatingSub(value uint64, subtrahends ...uint64) uint64 {
	for _, subtrahend := range subtrahends {
		if subtrahend > value {
			return 0
		}
		value -= subtrahend
	}
	return value
}
