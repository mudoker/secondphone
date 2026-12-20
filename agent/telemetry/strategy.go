// Package telemetry implements a cross-platform Strategy Pattern for
// OS-specific host telemetry collection (Linux, macOS, Windows, and fallback).
package telemetry

import (
	"context"
	"sync"

	"github.com/henrygd/beszel/internal/entities/container"
	"github.com/henrygd/beszel/internal/entities/system"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/mem"
	psutilNet "github.com/shirou/gopsutil/v4/net"
)

// Platform identifies the host operating system family for telemetry collection.
type Platform string

const (
	PlatformLinux   Platform = "linux"
	PlatformDarwin  Platform = "darwin"
	PlatformWindows Platform = "windows"
	PlatformOther   Platform = "other"
)

// HostDetailInput provides shared inputs collected before OS-specific resolution.
type HostDetailInput struct {
	DockerHostInfo container.HostInfo
	CPUInfo        []cpu.InfoStat
	GoArch         string
}

// HostDetails holds the resolved OS-specific static host metadata.
type HostDetails struct {
	OS       system.Os
	OSName   string
	Kernel   string
	CPUModel string
	Sockets  int
}

// SwapFunc fetches swap/pagefile memory stats on platforms where VirtualMemory omits them.
type SwapFunc func() (*mem.SwapMemoryStat, error)

// Strategy defines the OS-specific telemetry behaviors encapsulated per platform.
type Strategy interface {
	Platform() Platform
	UseDockerHostInfo() bool
	ResolveHostDetails(in HostDetailInput) HostDetails
	CollectLoadAvg(cpuPct float64, logicalCores int) ([3]float64, error)
	CollectSwap(v *mem.VirtualMemoryStat, swapFn SwapFunc) (total, free uint64)
	AdjustCPUTotal(t cpu.TimesStat, total float64) float64
	ListTCPConnections() ([]psutilNet.ConnectionStat, error)
	CollectFans(ctx context.Context) (map[string]uint16, error)
	SanitizeSensorKey(key string) (string, bool)
	SupportsNonGPUSysfsShadow() bool
	DiskIOTimeDelta(current, previous uint64) uint64
	RootMountPoint() string
}

// Collector is the Strategy Pattern context that delegates OS-specific telemetry
// calls to the active Strategy implementation. It is safe for concurrent use.
type Collector struct {
	mu       sync.RWMutex
	strategy Strategy
}

// NewCollector creates a Collector using s, falling back to DefaultStrategy if nil.
func NewCollector(s Strategy) *Collector {
	if s == nil {
		s = DefaultStrategy()
	}
	return &Collector{strategy: s}
}

// SetStrategy swaps the active telemetry Strategy at runtime.
func (c *Collector) SetStrategy(s Strategy) {
	if s == nil {
		return
	}
	c.mu.Lock()
	c.strategy = s
	c.mu.Unlock()
}

// Strategy returns the active telemetry Strategy.
func (c *Collector) Strategy() Strategy {
	c.mu.RLock()
	s := c.strategy
	c.mu.RUnlock()
	if s == nil {
		return DefaultStrategy()
	}
	return s
}

func (c *Collector) Platform() Platform {
	return c.Strategy().Platform()
}

func (c *Collector) UseDockerHostInfo() bool {
	return c.Strategy().UseDockerHostInfo()
}

func (c *Collector) ResolveHostDetails(in HostDetailInput) HostDetails {
	return c.Strategy().ResolveHostDetails(in)
}

func (c *Collector) CollectLoadAvg(cpuPct float64, logicalCores int) ([3]float64, error) {
	return c.Strategy().CollectLoadAvg(cpuPct, logicalCores)
}

func (c *Collector) CollectSwap(v *mem.VirtualMemoryStat, swapFn SwapFunc) (total, free uint64) {
	return c.Strategy().CollectSwap(v, swapFn)
}

func (c *Collector) AdjustCPUTotal(t cpu.TimesStat, total float64) float64 {
	return c.Strategy().AdjustCPUTotal(t, total)
}

func (c *Collector) ListTCPConnections() ([]psutilNet.ConnectionStat, error) {
	return c.Strategy().ListTCPConnections()
}

func (c *Collector) CollectFans(ctx context.Context) (map[string]uint16, error) {
	return c.Strategy().CollectFans(ctx)
}

func (c *Collector) SanitizeSensorKey(key string) (string, bool) {
	return c.Strategy().SanitizeSensorKey(key)
}

func (c *Collector) SupportsNonGPUSysfsShadow() bool {
	return c.Strategy().SupportsNonGPUSysfsShadow()
}

func (c *Collector) DiskIOTimeDelta(current, previous uint64) uint64 {
	return c.Strategy().DiskIOTimeDelta(current, previous)
}

func (c *Collector) RootMountPoint() string {
	return c.Strategy().RootMountPoint()
}

// NewStrategyForOS returns the concrete Strategy corresponding to a GOOS string.
func NewStrategyForOS(goos string) Strategy {
	switch goos {
	case "linux":
		return NewLinuxStrategy()
	case "darwin":
		return NewDarwinStrategy()
	case "windows":
		return NewWindowsStrategy()
	default:
		return NewFallbackStrategy()
	}
}
