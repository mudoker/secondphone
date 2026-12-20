//go:build !linux && !darwin && !windows

package telemetry

// DefaultStrategy returns the fallback telemetry strategy for other platforms.
func DefaultStrategy() Strategy {
	return NewFallbackStrategy()
}
