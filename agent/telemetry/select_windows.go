//go:build windows

package telemetry

// DefaultStrategy returns the Windows telemetry strategy.
func DefaultStrategy() Strategy {
	return NewWindowsStrategy()
}
