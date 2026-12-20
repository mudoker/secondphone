package telemetry

import (
	"context"
	"math"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/internal/entities/system"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/mem"
	psutilNet "github.com/shirou/gopsutil/v4/net"
)

var _ Strategy = (*WindowsStrategy)(nil)

// WindowsStrategy implements host telemetry collection for Windows systems.
// Because Windows has no POSIX load average, it synthesizes smooth 1m/5m/15m
// EWMA load averages from live CPU utilization and logical thread count.
type WindowsStrategy struct {
	mu          sync.Mutex
	initialized bool
	lastTime    time.Time
	load        [3]float64
	nowFn       func() time.Time
}

// NewWindowsStrategy returns a WindowsStrategy ready for concurrent collection.
func NewWindowsStrategy() *WindowsStrategy {
	return &WindowsStrategy{
		nowFn: time.Now,
	}
}

func (w *WindowsStrategy) Platform() Platform {
	return PlatformWindows
}

// UseDockerHostInfo returns false because Docker Desktop on Windows runs in a VM.
func (w *WindowsStrategy) UseDockerHostInfo() bool {
	return false
}

func (w *WindowsStrategy) ResolveHostDetails(in HostDetailInput) HostDetails {
	platform, _, version, _ := host.PlatformInformation()
	osName := strings.Replace(platform, "Microsoft ", "", 1)
	if osName == "" {
		osName = "Windows"
	}

	details := HostDetails{
		OS:     system.Windows,
		OSName: osName,
		Kernel: version,
	}
	if len(in.CPUInfo) > 0 {
		details.CPUModel = strings.TrimSpace(in.CPUInfo[0].ModelName)
		// On Windows, gopsutil returns one CPU InfoStat entry per physical package.
		details.Sockets = len(in.CPUInfo)
	}
	return details
}

// CollectLoadAvg maintains a 1m/5m/15m exponentially weighted moving average
// derived from CPU utilization scaled by logical core count.
func (w *WindowsStrategy) CollectLoadAvg(cpuPct float64, logicalCores int) ([3]float64, error) {
	clampedCPU := math.Min(100, math.Max(0, cpuPct))
	cores := float64(max(logicalCores, 1))
	instant := (clampedCPU / 100.0) * cores

	now := time.Now()
	if w.nowFn != nil {
		now = w.nowFn()
	}

	w.mu.Lock()
	defer w.mu.Unlock()

	if !w.initialized {
		w.initialized = true
		w.lastTime = now
		w.load = [3]float64{instant, instant, instant}
	} else {
		dt := math.Max(1.0, now.Sub(w.lastTime).Seconds())
		w.lastTime = now
		windows := [3]float64{60.0, 300.0, 900.0}
		for i, win := range windows {
			alpha := 1.0 - math.Exp(-dt/win)
			w.load[i] = w.load[i] + alpha*(instant-w.load[i])
		}
	}

	return [3]float64{
		utils.TwoDecimals(w.load[0]),
		utils.TwoDecimals(w.load[1]),
		utils.TwoDecimals(w.load[2]),
	}, nil
}

// CollectSwap reads Windows pagefile metrics via SwapMemory when VirtualMemory omits them.
func (w *WindowsStrategy) CollectSwap(v *mem.VirtualMemoryStat, swapFn SwapFunc) (total, free uint64) {
	if v != nil && v.SwapTotal != 0 {
		return v.SwapTotal, v.SwapFree
	}
	if swapFn == nil {
		swapFn = mem.SwapMemory
	}
	if s, err := swapFn(); err == nil && s != nil {
		return s.Total, s.Free
	}
	return 0, 0
}

func (w *WindowsStrategy) AdjustCPUTotal(_ cpu.TimesStat, total float64) float64 {
	return total
}

func (w *WindowsStrategy) ListTCPConnections() ([]psutilNet.ConnectionStat, error) {
	return psutilNet.Connections("tcp")
}

// CollectFans returns nil on Windows because fan RPMs come from LibreHardwareMonitor (LHM).
func (w *WindowsStrategy) CollectFans(_ context.Context) (map[string]uint16, error) {
	return nil, nil
}

func (w *WindowsStrategy) SanitizeSensorKey(key string) (string, bool) {
	trimmed := strings.TrimSpace(key)
	return trimmed, trimmed != ""
}

func (w *WindowsStrategy) SupportsNonGPUSysfsShadow() bool {
	return false
}

// DiskIOTimeDelta handles 64-bit monotonic disk I/O counters on Windows.
func (w *WindowsStrategy) DiskIOTimeDelta(current, previous uint64) uint64 {
	if current >= previous {
		return current - previous
	}
	return 0
}

// RootMountPoint returns the Windows system drive (e.g. "C:").
func (w *WindowsStrategy) RootMountPoint() string {
	if sd := os.Getenv("SystemDrive"); sd != "" {
		return sd
	}
	return "C:"
}
