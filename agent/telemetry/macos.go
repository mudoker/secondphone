package telemetry

import (
	"bufio"
	"context"
	"fmt"
	"math"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/henrygd/beszel/agent/utils"
	"github.com/henrygd/beszel/internal/entities/system"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/host"
	"github.com/shirou/gopsutil/v4/load"
	"github.com/shirou/gopsutil/v4/mem"
	psutilNet "github.com/shirou/gopsutil/v4/net"
)

var _ Strategy = (*DarwinStrategy)(nil)

// CommandRunner executes an external command and returns its combined stdout.
type CommandRunner func(ctx context.Context, name string, args ...string) ([]byte, error)

// DarwinStrategy implements host telemetry collection for macOS systems.
type DarwinStrategy struct {
	runCmd CommandRunner
}

// NewDarwinStrategy returns a DarwinStrategy using real OS commands.
func NewDarwinStrategy() *DarwinStrategy {
	return &DarwinStrategy{
		runCmd: defaultCommandRunner,
	}
}

func defaultCommandRunner(ctx context.Context, name string, args ...string) ([]byte, error) {
	return exec.CommandContext(ctx, name, args...).Output()
}

func (d *DarwinStrategy) cmdRunner() CommandRunner {
	if d.runCmd != nil {
		return d.runCmd
	}
	return defaultCommandRunner
}

func (d *DarwinStrategy) Platform() Platform {
	return PlatformDarwin
}

// UseDockerHostInfo returns false because Docker Desktop on macOS runs in a Linux VM.
func (d *DarwinStrategy) UseDockerHostInfo() bool {
	return false
}

func (d *DarwinStrategy) ResolveHostDetails(in HostDetailInput) HostDetails {
	_, _, version, _ := host.PlatformInformation()
	osName := "macOS"
	if version != "" {
		osName = fmt.Sprintf("macOS %s", version)
	}
	kernel, _ := host.KernelVersion()

	details := HostDetails{
		OS:     system.Darwin,
		OSName: osName,
		Kernel: kernel,
	}

	if len(in.CPUInfo) > 0 {
		details.CPUModel = strings.TrimSpace(in.CPUInfo[0].ModelName)
	}
	runner := d.cmdRunner()
	if details.CPUModel == "" {
		if out, err := runner(context.Background(), "sysctl", "-n", "machdep.cpu.brand_string"); err == nil {
			details.CPUModel = strings.TrimSpace(string(out))
		}
	}
	if out, err := runner(context.Background(), "sysctl", "-n", "hw.packages"); err == nil {
		if pkgs, err := strconv.Atoi(strings.TrimSpace(string(out))); err == nil && pkgs > 0 {
			details.Sockets = pkgs
		}
	}
	if details.Sockets == 0 && len(in.CPUInfo) > 0 {
		details.Sockets = 1
	}
	return details
}

func (d *DarwinStrategy) CollectLoadAvg(_ float64, _ int) ([3]float64, error) {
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

// CollectSwap fetches swap stats via SwapMemory when VirtualMemory omits them on macOS.
func (d *DarwinStrategy) CollectSwap(v *mem.VirtualMemoryStat, swapFn SwapFunc) (total, free uint64) {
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

func (d *DarwinStrategy) AdjustCPUTotal(_ cpu.TimesStat, total float64) float64 {
	return total
}

func (d *DarwinStrategy) ListTCPConnections() ([]psutilNet.ConnectionStat, error) {
	return psutilNet.Connections("tcp")
}

// CollectFans queries AppleSMCFan speeds via ioreg. Returns nil, nil on fanless Macs
// or when ioreg is unavailable.
func (d *DarwinStrategy) CollectFans(ctx context.Context) (map[string]uint16, error) {
	out, err := d.cmdRunner()(ctx, "ioreg", "-r", "-n", "AppleSMCFan")
	if err != nil || len(out) == 0 {
		return nil, nil
	}
	fans := ParseDarwinFansOutput(string(out))
	if len(fans) == 0 {
		return nil, nil
	}
	return fans, nil
}

var darwinFanKVRegexp = regexp.MustCompile(`"(CurrentSpeed|ActualSpeed|FanSpeed)"\s*=\s*([0-9]+(?:\.[0-9]+)?)`)

// ParseDarwinFansOutput extracts fan RPM readings from `ioreg -r -n AppleSMCFan` output.
func ParseDarwinFansOutput(output string) map[string]uint16 {
	fans := make(map[string]uint16)
	scanner := bufio.NewScanner(strings.NewReader(output))
	idx := 0
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		match := darwinFanKVRegexp.FindStringSubmatch(line)
		if len(match) != 3 {
			continue
		}
		rpmVal, err := strconv.ParseFloat(match[2], 64)
		if err != nil || math.IsNaN(rpmVal) || math.IsInf(rpmVal, 0) || rpmVal < 0 {
			continue
		}
		fans[fmt.Sprintf("fan%d", idx)] = uint16(min(math.Round(rpmVal), math.MaxUint16))
		idx++
	}
	if len(fans) == 0 {
		return nil
	}
	return fans
}

// SanitizeSensorKey drops malformed non-UTF-8 keys reported by gopsutil on macOS.
func (d *DarwinStrategy) SanitizeSensorKey(key string) (string, bool) {
	if !utf8.ValidString(key) {
		return "", false
	}
	trimmed := strings.TrimSpace(key)
	return trimmed, trimmed != ""
}

func (d *DarwinStrategy) SupportsNonGPUSysfsShadow() bool {
	return false
}

// DiskIOTimeDelta handles 64-bit monotonic disk I/O counters on macOS.
func (d *DarwinStrategy) DiskIOTimeDelta(current, previous uint64) uint64 {
	if current >= previous {
		return current - previous
	}
	return 0
}

func (d *DarwinStrategy) RootMountPoint() string {
	return "/"
}
