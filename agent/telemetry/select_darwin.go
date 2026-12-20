//go:build darwin

package telemetry

// DefaultStrategy returns the macOS telemetry strategy.
func DefaultStrategy() Strategy {
	return NewDarwinStrategy()
}
