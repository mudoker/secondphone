package telemetry

import (
	"bufio"
	"cmp"
	"context"
	"errors"
	"io"
	"math"
	"os"
	"path"
	"strings"

	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/internal/entities/system"
	psutilCommon "github.com/shirou/gopsutil/v4/common"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/load"
	"github.com/shirou/gopsutil/v4/mem"
	psutilNet "github.com/shirou/gopsutil/v4/net"
)

var _ Strategy = (*LinuxStrategy)(nil)

// LinuxStrategy implements host telemetry collection for Linux systems.
type LinuxStrategy struct {
	osReleasePath string
	cpuinfoPath   string
	sysrootPath   string
}

// NewLinuxStrategy returns a LinuxStrategy configured with default Linux paths.
func NewLinuxStrategy() *LinuxStrategy {
	return &LinuxStrategy{
		osReleasePath: "/etc/os-release",
		cpuinfoPath:   "/proc/cpuinfo",
		sysrootPath:   "/sysroot",
	}
}

func (l *LinuxStrategy) Platform() Platform {
	return PlatformLinux
}

func (l *LinuxStrategy) UseDockerHostInfo() bool {
	return true
}

func (l *LinuxStrategy) ResolveHostDetails(in HostDetailInput) HostDetails {
	details := HostDetails{
		OS:     system.Linux,
		OSName: in.DockerHostInfo.OperatingSystem,
		Kernel: in.DockerHostInfo.KernelVersion,
	}

	if details.OSName == "" {
		if prettyName, err := readOSPrettyName(l.osReleasePath); err == nil {
			details.OSName = prettyName
		} else {
			platform, _, _, _ := host.PlatformInformation()
			details.OSName = platform
		}
	}
	if details.Kernel == "" {
		details.Kernel, _ = host.KernelVersion()
	}

	if len(in.CPUInfo) > 0 {
		details.CPUModel = in.CPUInfo[0].ModelName
		details.Sockets = countLinuxSockets(in.CPUInfo, in.GoArch)
	}
	if details.CPUModel == "" {
		details.CPUModel = readCPUModelFromFile(l.cpuinfoPath)
	}
	return details
}

func (l *LinuxStrategy) CollectLoadAvg(_ float64, _ int) ([3]float64, error) {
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

func (l *LinuxStrategy) CollectSwap(v *mem.VirtualMemoryStat, _ SwapFunc) (total, free uint64) {
	if v == nil {
		return 0, 0
	}
	return v.SwapTotal, v.SwapFree
}

// AdjustCPUTotal excludes guest and guest_nice time from the total to match
// Linux kernel accounting (2.6.24+ / 3.2.0+).
func (l *LinuxStrategy) AdjustCPUTotal(t cpu.TimesStat, total float64) float64 {
	return total - t.Guest - t.GuestNice
}

// ListTCPConnections uses /proc/self net/tcp tables so gopsutil skips scanning
// every PID directory on Linux.
func (l *LinuxStrategy) ListTCPConnections() ([]psutilNet.ConnectionStat, error) {
	procSelf := path.Join(cmp.Or(os.Getenv("HOST_PROC"), "/proc"), "self")
	ctx := context.WithValue(
		context.Background(),
		psutilCommon.EnvKey,
		psutilCommon.EnvMap{psutilCommon.HostProcEnvKey: procSelf},
	)
	return psutilNet.ConnectionsWithoutUidsWithContext(ctx, "tcp")
}

// CollectFans returns nil on Linux because fans are read via hwmon sysfs.
func (l *LinuxStrategy) CollectFans(_ context.Context) (map[string]uint16, error) {
	return nil, nil
}

func (l *LinuxStrategy) SanitizeSensorKey(key string) (string, bool) {
	trimmed := strings.TrimSpace(key)
	return trimmed, trimmed != ""
}

func (l *LinuxStrategy) SupportsNonGPUSysfsShadow() bool {
	return true
}

// DiskIOTimeDelta handles Linux 32-bit unsigned wraparound in /proc/diskstats.
func (l *LinuxStrategy) DiskIOTimeDelta(current, previous uint64) uint64 {
	if current >= previous {
		return current - previous
	}
	if previous <= math.MaxUint32 {
		return current + (math.MaxUint32 + 1 - previous)
	}
	return 0
}

// RootMountPoint returns /sysroot on immutable Linux distributions when present,
// and "/" otherwise.
func (l *LinuxStrategy) RootMountPoint() string {
	osReleasePath := l.osReleasePath
	if osReleasePath == "" {
		osReleasePath = "/etc/os-release"
	}
	sysrootPath := l.sysrootPath
	if sysrootPath == "" {
		sysrootPath = "/sysroot"
	}
	if contentBytes, err := os.ReadFile(osReleasePath); err == nil {
		content := string(contentBytes)
		if (strings.Contains(content, "fedora") && strings.Contains(content, "silverblue")) ||
			strings.Contains(content, "coreos") ||
			strings.Contains(content, "flatcar") ||
			strings.Contains(content, "rhel-atomic") ||
			strings.Contains(content, "centos-atomic") {
			if _, err := os.Stat(sysrootPath); err == nil {
				return sysrootPath
			}
		}
	}
	if _, err := os.Stat("/run/ostree"); err == nil {
		if _, err := os.Stat(sysrootPath); err == nil {
			return sysrootPath
		}
	}
	return "/"
}

// cpuModelFallbackKeys are the field names to look for in /proc/cpuinfo when
// gopsutil fails to return a ModelName (e.g. MIPS / embedded targets).
var cpuModelFallbackKeys = []string{"cpu model", "system type"}

// ParseCPUModel scans /proc/cpuinfo content and returns a combined CPU model string.
func ParseCPUModel(r io.Reader) string {
	var lines []string
	scanner := bufio.NewScanner(r)
	for scanner.Scan() {
		lines = append(lines, scanner.Text())
	}
	var parts []string
	for _, key := range cpuModelFallbackKeys {
		for _, line := range lines {
			after, found := strings.CutPrefix(line, key)
			if !found {
				continue
			}
			after = strings.TrimSpace(after)
			if len(after) < 2 || after[0] != ':' {
				continue
			}
			if value := strings.TrimSpace(after[1:]); value != "" {
				parts = append(parts, value)
				break
			}
		}
	}
	return strings.Join(parts, " / ")
}

func readCPUModelFromFile(filepath string) string {
	if filepath == "" {
		filepath = "/proc/cpuinfo"
	}
	file, err := os.Open(filepath)
	if err != nil {
		return ""
	}
	defer file.Close()
	return ParseCPUModel(file)
}

func countLinuxSockets(info []cpu.InfoStat, goarch string) int {
	if goarch != "amd64" && goarch != "386" {
		return 0
	}
	ids := make(map[string]struct{})
	for _, c := range info {
		if c.PhysicalID != "" {
			ids[c.PhysicalID] = struct{}{}
		}
	}
	return len(ids)
}

func readOSPrettyName(filepath string) (string, error) {
	if filepath == "" {
		filepath = "/etc/os-release"
	}
	file, err := os.Open(filepath)
	if err != nil {
		return "", err
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		if after, ok := strings.CutPrefix(scanner.Text(), "PRETTY_NAME="); ok {
			return strings.Trim(after, `"`), nil
		}
	}
	return "", errors.New("pretty name not found")
}
