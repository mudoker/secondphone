//go:build linux

package telemetry

// DefaultStrategy returns the Linux telemetry strategy.
func DefaultStrategy() Strategy {
	return NewLinuxStrategy()
}
