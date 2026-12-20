package telemetry

import (
	"context"
	"strings"

	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/internal/entities/system"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/load"
	"github.com/shirou/gopsutil/v4/mem"
	psutilNet "github.com/shirou/gopsutil/v4/net"
)

var _ Strategy = (*FallbackStrategy)(nil)

// FallbackStrategy implements host telemetry collection for FreeBSD and other Unix systems.
type FallbackStrategy struct{}

// NewFallbackStrategy returns a FallbackStrategy.
func NewFallbackStrategy() *FallbackStrategy {
	return &FallbackStrategy{}
}

func (f *FallbackStrategy) Platform() Platform {
	return PlatformOther
}

func (f *FallbackStrategy) UseDockerHostInfo() bool {
	return true
}

func (f *FallbackStrategy) ResolveHostDetails(in HostDetailInput) HostDetails {
	platform, _, _, _ := host.PlatformInformation()
	kernel, _ := host.KernelVersion()

	details := HostDetails{
		Kernel: kernel,
	}
	if platform == "freebsd" {
		details.OS = system.Freebsd
		if prettyName, err := readOSPrettyName("/etc/os-release"); err == nil {
			details.OSName = prettyName
		} else {
			details.OSName = "FreeBSD"
		}
	} else {
		details.OS = system.Linux
		details.OSName = in.DockerHostInfo.OperatingSystem
		if details.OSName == "" {
			if prettyName, err := readOSPrettyName("/etc/os-release"); err == nil {
				details.OSName = prettyName
			} else {
				details.OSName = platform
			}
		}
	}
	if len(in.CPUInfo) > 0 {
		details.CPUModel = strings.TrimSpace(in.CPUInfo[0].ModelName)
	}
	return details
}

func (f *FallbackStrategy) CollectLoadAvg(_ float64, _ int) ([3]float64, error) {
	avgstat, err := load.Avg()
	if err != nil {
		return [3]float64{}, err
	}
	return [3]float64{
		utils.TwoDecimals(avgstat.Load1),
		utils.TwoDecimals(avgstat.Load5),
		utils.TwoDecimals(avgstat.Load15),
	}, nil
}

func (f *FallbackStrategy) CollectSwap(v *mem.VirtualMemoryStat, swapFn SwapFunc) (total, free uint64) {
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

func (f *FallbackStrategy) AdjustCPUTotal(_ cpu.TimesStat, total float64) float64 {
	return total
}

func (f *FallbackStrategy) ListTCPConnections() ([]psutilNet.ConnectionStat, error) {
	return psutilNet.Connections("tcp")
}

func (f *FallbackStrategy) CollectFans(_ context.Context) (map[string]uint16, error) {
	return nil, nil
}

func (f *FallbackStrategy) SanitizeSensorKey(key string) (string, bool) {
	trimmed := strings.TrimSpace(key)
	return trimmed, trimmed != ""
}

func (f *FallbackStrategy) SupportsNonGPUSysfsShadow() bool {
	return false
}

func (f *FallbackStrategy) DiskIOTimeDelta(current, previous uint64) uint64 {
	if current >= previous {
		return current - previous
	}
	return 0
}

func (f *FallbackStrategy) RootMountPoint() string {
	return "/"
}
