package telemetry

import (
	"context"
	"errors"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/henrygd/beszel/internal/entities/container"
	"github.com/henrygd/beszel/internal/entities/system"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/mem"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestNewStrategyForOS(t *testing.T) {
	assert.Equal(t, PlatformLinux, NewStrategyForOS("linux").Platform())
	assert.Equal(t, PlatformDarwin, NewStrategyForOS("darwin").Platform())
	assert.Equal(t, PlatformWindows, NewStrategyForOS("windows").Platform())
	assert.Equal(t, PlatformOther, NewStrategyForOS("freebsd").Platform())
}

func TestDefaultStrategyMatchesGOOS(t *testing.T) {
	s := DefaultStrategy()
	require.NotNil(t, s)
	switch runtime.GOOS {
	case "linux":
		assert.Equal(t, PlatformLinux, s.Platform())
	case "darwin":
		assert.Equal(t, PlatformDarwin, s.Platform())
	case "windows":
		assert.Equal(t, PlatformWindows, s.Platform())
	default:
		assert.Equal(t, PlatformOther, s.Platform())
	}
}

func TestCollectorSwapStrategy(t *testing.T) {
	c := NewCollector(NewLinuxStrategy())
	assert.Equal(t, PlatformLinux, c.Platform())
	assert.True(t, c.UseDockerHostInfo())

	c.SetStrategy(NewDarwinStrategy())
	assert.Equal(t, PlatformDarwin, c.Platform())
	assert.False(t, c.UseDockerHostInfo())

	c.SetStrategy(nil)
	assert.Equal(t, PlatformDarwin, c.Platform(), "nil SetStrategy should be ignored")

	c.SetStrategy(NewWindowsStrategy())
	assert.Equal(t, PlatformWindows, c.Platform())
	assert.False(t, c.UseDockerHostInfo())
}

func TestLinuxStrategy(t *testing.T) {
	dir := t.TempDir()
	osRelease := filepath.Join(dir, "os-release")
	cpuinfo := filepath.Join(dir, "cpuinfo")
	sysroot := filepath.Join(dir, "sysroot")
	require.NoError(t, os.WriteFile(osRelease, []byte("PRETTY_NAME=\"Fedora Silverblue 42\"\nID=fedora\nVARIANT_ID=silverblue\n"), 0o644))
	require.NoError(t, os.WriteFile(cpuinfo, []byte("system type\t: MediaTek MT7621\ncpu model\t: MIPS 1004Kc V2.15\n"), 0o644))
	require.NoError(t, os.MkdirAll(sysroot, 0o755))

	l := &LinuxStrategy{
		osReleasePath: osRelease,
		cpuinfoPath:   cpuinfo,
		sysrootPath:   sysroot,
	}

	assert.True(t, l.UseDockerHostInfo())
	assert.True(t, l.SupportsNonGPUSysfsShadow())

	// Docker HostInfo preferred when populated
	details := l.ResolveHostDetails(HostDetailInput{
		DockerHostInfo: container.HostInfo{OperatingSystem: "Arch Linux", KernelVersion: "6.12.0"},
		CPUInfo:        []cpu.InfoStat{{ModelName: "AMD Ryzen 9", PhysicalID: "0"}, {ModelName: "AMD Ryzen 9", PhysicalID: "0"}, {ModelName: "AMD Ryzen 9", PhysicalID: "1"}},
		GoArch:         "amd64",
	})
	assert.Equal(t, system.Linux, details.OS)
	assert.Equal(t, "Arch Linux", details.OSName)
	assert.Equal(t, "6.12.0", details.Kernel)
	assert.Equal(t, "AMD Ryzen 9", details.CPUModel)
	assert.Equal(t, 2, details.Sockets)

	// Fallback to os-release and /proc/cpuinfo
	fallbackDetails := l.ResolveHostDetails(HostDetailInput{GoArch: "mipsle"})
	assert.Equal(t, "Fedora Silverblue 42", fallbackDetails.OSName)
	assert.Equal(t, "MIPS 1004Kc V2.15 / MediaTek MT7621", fallbackDetails.CPUModel)
	assert.Equal(t, 0, fallbackDetails.Sockets)

	// Guest CPU time excluded on Linux
	adj := l.AdjustCPUTotal(cpu.TimesStat{Guest: 5, GuestNice: 2}, 100)
	assert.Equal(t, 93.0, adj)

	// Swap comes directly from VirtualMemory on Linux (never calls swapFn)
	called := false
	tot, free := l.CollectSwap(&mem.VirtualMemoryStat{SwapTotal: 4096, SwapFree: 1024}, func() (*mem.SwapMemoryStat, error) {
		called = true
		return &mem.SwapMemoryStat{Total: 9999, Free: 9999}, nil
	})
	assert.False(t, called)
	assert.Equal(t, uint64(4096), tot)
	assert.Equal(t, uint64(1024), free)

	// 32-bit wraparound handling
	assert.Equal(t, uint64(50), l.DiskIOTimeDelta(150, 100))
	assert.Equal(t, uint64(110), l.DiskIOTimeDelta(10, math.MaxUint32-99))
	assert.Equal(t, uint64(0), l.DiskIOTimeDelta(10, math.MaxUint32+100))

	// Immutable root mount detection
	assert.Equal(t, sysroot, l.RootMountPoint())
	l.sysrootPath = filepath.Join(dir, "missing-sysroot")
	assert.Equal(t, "/", l.RootMountPoint())

	// ParseCPUModel
	assert.Equal(t, "MIPS 1004Kc V2.15", ParseCPUModel(strings.NewReader("cpu model : MIPS 1004Kc V2.15\n")))
}

func TestDarwinStrategy(t *testing.T) {
	d := &DarwinStrategy{
		runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
			if name == "sysctl" && len(args) == 2 {
				switch args[1] {
				case "machdep.cpu.brand_string":
					return []byte("Apple M4 Pro\n"), nil
				case "hw.packages":
					return []byte("1\n"), nil
				}
			}
			if name == "ioreg" {
				return []byte(`
+-o AppleSMCFan <class AppleSMCFan>
    "CurrentSpeed" = 1842.4
    "ActualSpeed" = 2100
`), nil
			}
			return nil, errors.New("unexpected command")
		},
	}

	assert.False(t, d.UseDockerHostInfo())
	assert.False(t, d.SupportsNonGPUSysfsShadow())
	assert.Equal(t, "/", d.RootMountPoint())
	assert.Equal(t, 100.0, d.AdjustCPUTotal(cpu.TimesStat{Guest: 5, GuestNice: 2}, 100))

	details := d.ResolveHostDetails(HostDetailInput{})
	assert.Equal(t, system.Darwin, details.OS)
	assert.Equal(t, "Apple M4 Pro", details.CPUModel)
	assert.Equal(t, 1, details.Sockets)
	assert.True(t, strings.HasPrefix(details.OSName, "macOS"))

	// Swap fallback when VirtualMemory omits swap
	const gib = uint64(1 << 30)
	tot, free := d.CollectSwap(&mem.VirtualMemoryStat{}, func() (*mem.SwapMemoryStat, error) {
		return &mem.SwapMemoryStat{Total: 4 * gib, Free: gib}, nil
	})
	assert.Equal(t, 4*gib, tot)
	assert.Equal(t, gib, free)

	// Sensor key sanitization rejects invalid UTF-8
	key, ok := d.SanitizeSensorKey("SOC MTR Temp")
	assert.True(t, ok)
	assert.Equal(t, "SOC MTR Temp", key)
	_, ok = d.SanitizeSensorKey(string([]byte{0xff, 0xfe}))
	assert.False(t, ok)

	// Fan parsing
	fans, err := d.CollectFans(context.Background())
	require.NoError(t, err)
	assert.Equal(t, map[string]uint16{"fan0": 1842, "fan1": 2100}, fans)
	assert.Nil(t, ParseDarwinFansOutput(""))

	// 64-bit monotonic disk I/O delta
	assert.Equal(t, uint64(25), d.DiskIOTimeDelta(125, 100))
	assert.Equal(t, uint64(0), d.DiskIOTimeDelta(50, 100))
}

func TestWindowsStrategy(t *testing.T) {
	now := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	w := &WindowsStrategy{nowFn: func() time.Time { return now }}

	assert.False(t, w.UseDockerHostInfo())
	assert.False(t, w.SupportsNonGPUSysfsShadow())
	assert.Equal(t, 100.0, w.AdjustCPUTotal(cpu.TimesStat{Guest: 5, GuestNice: 2}, 100))

	details := w.ResolveHostDetails(HostDetailInput{
		CPUInfo: []cpu.InfoStat{{ModelName: "AMD Ryzen 7 7840U"}, {ModelName: "AMD Ryzen 7 7840U"}},
	})
	assert.Equal(t, system.Windows, details.OS)
	assert.Equal(t, "AMD Ryzen 7 7840U", details.CPUModel)
	assert.Equal(t, 2, details.Sockets)

	// EWMA load average: seeds on first sample, converges smoothly across ticks
	l1, err := w.CollectLoadAvg(50, 8)
	require.NoError(t, err)
	assert.Equal(t, [3]float64{4, 4, 4}, l1)

	now = now.Add(60 * time.Second)
	l2, err := w.CollectLoadAvg(100, 8)
	require.NoError(t, err)
	assert.Greater(t, l2[0], l2[1], "1m EWMA should react faster than 5m")
	assert.Greater(t, l2[1], l2[2], "5m EWMA should react faster than 15m")
	assert.Greater(t, l2[0], 4.0)
	assert.Less(t, l2[0], 8.0)

	// Swap fallback for Windows pagefile
	const gib = uint64(1 << 30)
	tot, free := w.CollectSwap(&mem.VirtualMemoryStat{}, func() (*mem.SwapMemoryStat, error) {
		return &mem.SwapMemoryStat{Total: 8 * gib, Free: 6 * gib}, nil
	})
	assert.Equal(t, 8*gib, tot)
	assert.Equal(t, 6*gib, free)

	// RootMountPoint respects SystemDrive env or falls back to C:
	t.Setenv("SystemDrive", "D:")
	assert.Equal(t, "D:", w.RootMountPoint())
	t.Setenv("SystemDrive", "")
	assert.Equal(t, "C:", w.RootMountPoint())

	// 64-bit monotonic disk I/O delta
	assert.Equal(t, uint64(40), w.DiskIOTimeDelta(140, 100))
	assert.Equal(t, uint64(0), w.DiskIOTimeDelta(50, 100))
}
