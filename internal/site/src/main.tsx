import "./index.css"
import { i18n } from "@lingui/core"
import { I18nProvider } from "@lingui/react"
import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { DirectionProvider } from "@radix-ui/react-direction"
import { lazy, memo, type ReactNode, Suspense, useCallback, useEffect, useMemo, useState } from "react"
import ReactDOM from "react-dom/client"
import { $router, navigate } from "@/components/router.tsx"
import Settings from "@/components/routes/settings/layout.tsx"
import type { TelemetrySection } from "@/components/routes/telemetry.tsx"
import { AppErrorBoundary, ConnectionErrorPage, NotFoundPage } from "@/components/status-pages.tsx"
import { SwipePager, type SwipeSlide } from "@/components/swipe-navigator.tsx"
import { ThemeProvider } from "@/components/theme-provider.tsx"
import { Toaster } from "@/components/ui/toaster.tsx"
import { alertManager } from "@/lib/alerts"
import { isAdmin, pb, updateUserSettings } from "@/lib/api.ts"
import { dynamicActivate, getLocale } from "@/lib/i18n"
import {
	$authenticated,
	$copyContent,
	$direction,
	$newVersion,
	$publicKey,
	$userSettings,
	defaultLayoutWidth,
} from "@/lib/stores.ts"
import * as systemsManager from "@/lib/systemsManager.ts"
import { $appForeground, bindForegroundLifecycle } from "@/lib/foreground.ts"
import type { BeszelInfo, UpdateInfo } from "./types"

bindForegroundLifecycle()

const Desk = lazy(() => import("@/components/routes/desk.tsx"))
const Home = lazy(() => import("@/components/routes/home.tsx"))
const Telemetry = lazy(() => import("@/components/routes/telemetry.tsx"))
const CopyToClipboardDialog = lazy(() => import("@/components/copy-to-clipboard.tsx"))
const ActiveAlerts = lazy(() => import("@/components/active-alerts.tsx").then((m) => ({ default: m.ActiveAlerts })))

// Circular swipe sequence: Clock -> Admin -> Core -> Memory -> Net & Disk -> Thermal -> GPU -> Apps -> Settings -> Clock
type SlideTarget =
	| { route: "desk" }
	| { route: "home" }
	| { route: "telemetry"; section: TelemetrySection }
	| { route: "settings" }

const SLIDE_TARGETS: readonly SlideTarget[] = [
	{ route: "desk" },
	{ route: "home" },
	{ route: "telemetry", section: "core" },
	{ route: "telemetry", section: "memory" },
	{ route: "telemetry", section: "io" },
	{ route: "telemetry", section: "thermal" },
	{ route: "telemetry", section: "gpu" },
	{ route: "telemetry", section: "apps" },
	{ route: "settings" },
]

function routeToSlideIndex(page: { route: string; params?: Record<string, string | undefined> } | undefined): number {
	if (!page) return 0
	switch (page.route) {
		case "desk":
			return 0
		case "home":
			return 1
		case "system":
			return 2
		case "telemetry": {
			const sec = page.params?.section
			const idx = SLIDE_TARGETS.findIndex((t) => t.route === "telemetry" && t.section === sec)
			return idx >= 0 ? idx : 2
		}
		case "settings":
			return SLIDE_TARGETS.length - 1
		default:
			return 0
	}
}

const PageFrame = memo(function PageFrame({ layoutWidth, children }: { layoutWidth: number; children: ReactNode }) {
	return (
		<div
			style={{ "--container": `${layoutWidth}px` } as React.CSSProperties}
			className="flex h-dvh w-screen flex-col overflow-hidden bg-background pt-[max(0.5rem,env(safe-area-inset-top,0px))] pb-[max(0.75rem,calc(env(safe-area-inset-bottom,0px)+0.35rem))] pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]"
		>
			<div className="container flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain px-0 scrollbar-hide">
				<Suspense>{children}</Suspense>
			</div>
		</div>
	)
})

const DataBootstrap = memo(() => {
	useEffect(() => {
		const unsubscribeAuth = pb.authStore.onChange(() => {
			$authenticated.set(pb.authStore.isValid)
		})
		pb.send<BeszelInfo>("/api/beszel/info", {}).then((data) => {
			$publicKey.set(data.key)
			if (data.cu && isAdmin()) {
				pb.send<UpdateInfo>("/api/beszel/update", {}).then($newVersion.set)
			}
		})
		updateUserSettings()
		systemsManager.init()
		const startStreams = () =>
			systemsManager.refresh().then(systemsManager.subscribe).then(alertManager.refresh).then(alertManager.subscribe)
		const stopStreams = () => {
			alertManager.unsubscribe()
			systemsManager.unsubscribe()
			// closes the underlying SSE connection so the phone's Wi-Fi radio can fully idle
			pb.realtime.unsubscribe().catch(() => {})
		}
		if ($appForeground.get()) startStreams()

		// Foreground-only: tear down every network stream when the app is left, rebuild on return
		const unsubscribeForeground = $appForeground.listen((foreground) => {
			if (foreground) startStreams()
			else stopStreams()
		})
		return () => {
			unsubscribeAuth()
			unsubscribeForeground()
			stopStreams()
		}
	}, [])
	return null
})

const Layout = () => {
	const authenticated = useStore($authenticated)
	const copyContent = useStore($copyContent)
	const direction = useStore($direction)
	const page = useStore($router)
	const { layoutWidth } = useStore($userSettings, { keys: ["layoutWidth"] })
	const [connectError, setConnectError] = useState<string | null>(null)
	const [retrying, setRetrying] = useState(false)

	const widthVal = layoutWidth ?? defaultLayoutWidth
	const activeIndex = routeToSlideIndex(page)

	useEffect(() => {
		document.documentElement.dir = direction
	}, [direction])

	const tryAutoAuth = useCallback(() => {
		setRetrying(true)
		pb.collection("users")
			.authRefresh({ requestKey: null })
			.then(() => {
				if (pb.authStore.isValid) {
					setConnectError(null)
					$authenticated.set(true)
				} else {
					setConnectError("Hub did not return an active session. Ensure AUTO_LOGIN is enabled.")
				}
			})
			.catch((err) => {
				setConnectError(err?.message || "Unable to reach the Second Phone hub.")
			})
			.finally(() => {
				setRetrying(false)
			})
	}, [])

	useEffect(() => {
		if (authenticated) return
		tryAutoAuth()
	}, [authenticated, tryAutoAuth])

	// Auto-reload iOS PWA whenever a newer build is served by the hub
	useEffect(() => {
		const getEntryScript = (docText: string) => docText.match(/\/assets\/index-[^"']+\.js/)?.[0]
		const currentScript = Array.from(document.querySelectorAll("script[src]"))
			.map((el) => el.getAttribute("src") || "")
			.find((src) => src.includes("/assets/index-"))
		if (!currentScript) return

		const checkUpdate = () => {
			if (!$appForeground.get()) return
			fetch(`${window.location.origin}/?_v=${Date.now()}`, { cache: "no-store" })
				.then((r) => (r.ok ? r.text() : ""))
				.then((html) => {
					const latest = getEntryScript(html)
					if (latest && !currentScript.endsWith(latest)) {
						window.location.reload()
					}
				})
				.catch(() => {})
		}

		let id: number | undefined
		const stop = () => {
			window.clearInterval(id)
			id = undefined
		}
		const start = () => {
			stop()
			id = window.setInterval(checkUpdate, 600_000)
		}
		if ($appForeground.get()) start()
		const unsubscribeForeground = $appForeground.listen((foreground) => {
			if (foreground) {
				checkUpdate()
				start()
			} else {
				stop()
			}
		})
		return () => {
			stop()
			unsubscribeForeground()
		}
	}, [])

	const handleIndexChange = useCallback((idx: number) => {
		const target = SLIDE_TARGETS[idx] ?? SLIDE_TARGETS[0]
		if (target.route === "settings") {
			navigate(getPagePath($router, "settings", { name: "general" }))
		} else if (target.route === "telemetry") {
			navigate(getPagePath($router, "telemetry", { section: target.section }))
		} else {
			navigate(getPagePath($router, target.route))
		}
	}, [])

	const systemId = page?.route === "system" ? page.params.id : null
	const onSettings = activeIndex === SLIDE_TARGETS.length - 1

	// Pause 1s live metrics while viewing Settings so phone Wi-Fi radio & CPU idle cleanly
	useEffect(() => {
		systemsManager.setRealtimePaused("settings", onSettings)
		return () => systemsManager.setRealtimePaused("settings", false)
	}, [onSettings])

	// Mount only active slide + immediate circular neighbors to keep browser RAM minimal
	const slides: SwipeSlide[] = useMemo(() => {
		const n = SLIDE_TARGETS.length
		const prevIdx = (activeIndex - 1 + n) % n
		const nextIdx = (activeIndex + 1) % n
		const isNear = (idx: number) => idx === activeIndex || idx === prevIdx || idx === nextIdx

		return SLIDE_TARGETS.map((target, idx) => {
			if (target.route === "desk") {
				return {
					id: "desk",
					content: (
						<Suspense>
							<Desk active={activeIndex === 0} />
						</Suspense>
					),
				}
			}
			if (target.route === "home") {
				return {
					id: "home",
					content: (
						<PageFrame layoutWidth={widthVal}>
							<ActiveAlerts className="mb-3" />
							{isNear(idx) ? <Home active={activeIndex === 1} /> : null}
						</PageFrame>
					),
				}
			}
			if (target.route === "telemetry") {
				return {
					id: `telemetry-${target.section}`,
					content: (
						<PageFrame layoutWidth={widthVal}>
							{isNear(idx) ? <Telemetry section={target.section} systemId={systemId} active={idx === activeIndex} /> : null}
						</PageFrame>
					),
				}
			}
			return {
				id: "settings",
				content: <PageFrame layoutWidth={widthVal}>{isNear(idx) ? <Settings /> : null}</PageFrame>,
			}
		})
	}, [widthVal, systemId, activeIndex])

	return (
		<DirectionProvider dir={direction}>
			{!authenticated ? (
				connectError ? (
					<ConnectionErrorPage message={connectError} retrying={retrying} onRetry={tryAutoAuth} />
				) : (
					<div className="h-dvh w-screen bg-black" />
				)
			) : !page ? (
				<NotFoundPage />
			) : (
				<>
					<DataBootstrap />
					<SwipePager slides={slides} activeIndex={activeIndex} onIndexChange={handleIndexChange} clockIndex={0} />
					{copyContent && (
						<Suspense>
							<CopyToClipboardDialog content={copyContent} />
						</Suspense>
					)}
				</>
			)}
		</DirectionProvider>
	)
}

const I18nApp = () => {
	useEffect(() => {
		dynamicActivate(getLocale())
	}, [])

	return (
		<I18nProvider i18n={i18n}>
			<ThemeProvider>
				<AppErrorBoundary>
					<Layout />
				</AppErrorBoundary>
				<Toaster />
			</ThemeProvider>
		</I18nProvider>
	)
}

ReactDOM.createRoot(document.getElementById("app") as HTMLElement).render(<I18nApp />)
