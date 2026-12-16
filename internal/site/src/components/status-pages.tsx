import { getPagePath } from "@nanostores/router"
import {
	AlertTriangleIcon,
	ClockIcon,
	CompassIcon,
	LayoutDashboardIcon,
	RefreshCwIcon,
	WifiOffIcon,
} from "lucide-react"
import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from "react"
import { $router, navigate } from "@/components/router"
import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

/** Sleek 404 Not Found page */
export function NotFoundPage() {
	const path = typeof window !== "undefined" ? window.location.pathname : ""
	return (
		<div className="app-page-enter flex min-h-[70dvh] w-full items-center justify-center px-4 py-12">
			<div className="w-full max-w-md rounded-3xl border border-border/80 bg-card/90 p-7 text-center shadow-xl dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_24px_60px_-24px_rgba(0,0,0,0.9)]">
				<div className="mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-400/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-sky-600 dark:text-sky-300">
					<CompassIcon className="h-3 w-3" />
					HTTP 404 · Not Found
				</div>
				<div className="text-6xl font-semibold tracking-tighter tabular-nums text-foreground">404</div>
				<p className="mt-2 text-sm text-muted-foreground">
					This view doesn&apos;t exist
					{path ? (
						<>
							{" "}
							(<code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">{path}</code>)
						</>
					) : null}
					.
				</p>
				<div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
					<button
						type="button"
						onClick={() => navigate(getPagePath($router, "desk"))}
						className={cn(buttonVariants({ variant: "default" }), "gap-1.5 rounded-full px-5")}
					>
						<ClockIcon className="h-4 w-4" />
						StandBy Desk
					</button>
					<button
						type="button"
						onClick={() => navigate(getPagePath($router, "home"))}
						className={cn(buttonVariants({ variant: "outline" }), "gap-1.5 rounded-full px-5")}
					>
						<LayoutDashboardIcon className="h-4 w-4" />
						Admin Hub
					</button>
				</div>
			</div>
		</div>
	)
}

interface ConnectionErrorPageProps {
	message?: string
	retrying?: boolean
	onRetry: () => void
}

/** Shown when the Hub is unreachable or Wi-Fi drops before initial load, with auto-retry */
export function ConnectionErrorPage({ message, retrying = false, onRetry }: ConnectionErrorPageProps) {
	const [countdown, setCountdown] = useState(5)
	const [isOffline, setIsOffline] = useState(typeof navigator !== "undefined" ? !navigator.onLine : false)

	useEffect(() => {
		const onOnline = () => {
			setIsOffline(false)
			onRetry()
		}
		const onOffline = () => setIsOffline(true)
		window.addEventListener("online", onOnline)
		window.addEventListener("offline", onOffline)
		return () => {
			window.removeEventListener("online", onOnline)
			window.removeEventListener("offline", onOffline)
		}
	}, [onRetry])

	useEffect(() => {
		if (retrying) return
		setCountdown(5)
		const id = window.setInterval(() => {
			setCountdown((c) => {
				if (c <= 1) {
					onRetry()
					return 5
				}
				return c - 1
			})
		}, 1000)
		return () => window.clearInterval(id)
	}, [onRetry, retrying])

	return (
		<div className="desk-surface flex min-h-dvh w-screen items-center justify-center p-4" data-palette="cyan">
			<div className="desk-card desk-stagger-1 w-full max-w-md rounded-3xl border p-7 text-center">
				<div className="mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-amber-300">
					<WifiOffIcon className="h-3 w-3" />
					{isOffline ? "No Wi-Fi Connection" : "Hub Unreachable"}
				</div>
				<h1 className="text-xl font-semibold tracking-tight text-white">Unable to connect to your PC</h1>
				<p className="mt-2 text-sm text-white/60">
					{isOffline
						? "Your phone appears to be offline. Reconnect to the same Wi-Fi network as your Linux host."
						: message || "Make sure the Second Phone hub is running and both devices are on the same Wi-Fi."}
				</p>
				<div className="mt-6 flex flex-col items-center gap-3">
					<button
						type="button"
						onClick={onRetry}
						disabled={retrying}
						className="desk-btn inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm font-semibold text-black disabled:opacity-60"
					>
						<RefreshCwIcon className={cn("h-4 w-4", retrying && "animate-spin")} />
						{retrying ? "Connecting..." : "Retry Now"}
					</button>
					<span className="text-xs tabular-nums text-white/45">
						{retrying ? "Checking hub..." : `Auto-retrying in ${countdown}s`}
					</span>
				</div>
			</div>
		</div>
	)
}

interface ErrorBoundaryState {
	error: Error | null
}

/** Catches unexpected runtime errors cleanly instead of crashing to a blank screen */
export class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
	state: ErrorBoundaryState = { error: null }

	static getDerivedStateFromError(error: Error): ErrorBoundaryState {
		return { error }
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		console.error("AppErrorBoundary caught:", error, info)
	}

	render() {
		if (!this.state.error) {
			return this.props.children
		}
		return (
			<div className="desk-surface flex min-h-dvh w-screen items-center justify-center p-4" data-palette="crimson">
				<div className="desk-card w-full max-w-md rounded-3xl border p-7 text-center">
					<div className="mx-auto mb-4 inline-flex items-center gap-1.5 rounded-full border border-rose-500/35 bg-rose-500/15 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-rose-300">
						<AlertTriangleIcon className="h-3 w-3" />
						Unexpected Error
					</div>
					<h1 className="text-xl font-semibold tracking-tight text-white">Something went wrong</h1>
					<p className="mt-2 break-words rounded-xl border border-white/10 bg-black/60 px-3 py-2 font-mono text-xs text-white/70">
						{this.state.error.message || "Unknown render error"}
					</p>
					<div className="mt-6 flex items-center justify-center gap-2.5">
						<button
							type="button"
							onClick={() => window.location.reload()}
							className="desk-btn inline-flex items-center gap-1.5 rounded-full bg-white px-5 py-2 text-sm font-semibold text-black"
						>
							<RefreshCwIcon className="h-4 w-4" />
							Reload
						</button>
						<button
							type="button"
							onClick={() => {
								this.setState({ error: null })
								navigate(getPagePath($router, "desk"))
							}}
							className="desk-btn inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white"
						>
							<ClockIcon className="h-4 w-4" />
							Desk
						</button>
					</div>
				</div>
			</div>
		)
	}
}
