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
import type { BeszelInfo, UpdateInfo } from "./types"

const Home = lazy(() => import("@/components/routes/home.tsx"))
const Desk = lazy(() => import("@/components/routes/desk.tsx"))
const Containers = lazy(() => import("@/components/routes/containers.tsx"))
const Smart = lazy(() => import("@/components/routes/smart.tsx"))
const Monitors = lazy(() => import("@/components/routes/monitors.tsx"))
const SystemDetail = lazy(() => import("@/components/routes/system.tsx"))
const CopyToClipboardDialog = lazy(() => import("@/components/copy-to-clipboard.tsx"))
const ActiveAlerts = lazy(() => import("@/components/active-alerts.tsx").then((m) => ({ default: m.ActiveAlerts })))

const SWIPE_ROUTES = ["desk", "home", "containers", "smart", "monitors", "settings"] as const

function routeToSlideIndex(route: string | undefined): number {
	switch (route) {
		case "desk":
			return 0
		case "home":
		case "system":
			return 1
		case "containers":
			return 2
		case "smart":
			return 3
		case "monitors":
			return 4
		case "settings":
			return 5
		default:
			return 0
	}
}

const PageFrame = memo(function PageFrame({ layoutWidth, children }: { layoutWidth: number; children: ReactNode }) {
	return (
		<div
			style={{ "--container": `${layoutWidth}px` } as React.CSSProperties}
			className="flex h-dvh w-screen flex-col overflow-hidden bg-background pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]"
		>
			<div className="container flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-contain scrollbar-hide">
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
		systemsManager.refresh().then(systemsManager.subscribe).then(alertManager.refresh).then(alertManager.subscribe)
		return () => {
			unsubscribeAuth()
			alertManager.unsubscribe()
			systemsManager.unsubscribe()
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
	const activeIndex = routeToSlideIndex(page?.route)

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
			if (document.visibilityState !== "visible") return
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

		const id = window.setInterval(checkUpdate, 600_000)
		document.addEventListener("visibilitychange", checkUpdate)
		return () => {
			window.clearInterval(id)
			document.removeEventListener("visibilitychange", checkUpdate)
		}
	}, [])

	const handleIndexChange = useCallback((idx: number) => {
		const route = SWIPE_ROUTES[idx] ?? "desk"
		if (route === "settings") {
			navigate(getPagePath($router, "settings", { name: "general" }))
		} else {
			navigate(getPagePath($router, route))
		}
	}, [])

	const systemId = page?.route === "system" ? page.params.id : null

	// Mount only active slide + immediate circular neighbors to keep iOS Safari RAM minimal
	const slides: SwipeSlide[] = useMemo(() => {
		const n = SWIPE_ROUTES.length
		const prevIdx = (activeIndex - 1 + n) % n
		const nextIdx = (activeIndex + 1) % n
		const isNear = (idx: number) => idx === activeIndex || idx === prevIdx || idx === nextIdx

		return [
			{
				id: "desk",
				content: (
					<Suspense>
						<Desk />
					</Suspense>
				),
			},
			{
				id: "home",
				content: (
					<PageFrame layoutWidth={widthVal}>
						<ActiveAlerts className="mb-3" />
						{systemId ? <SystemDetail id={systemId} /> : isNear(1) ? <Home /> : null}
					</PageFrame>
				),
			},
			{
				id: "containers",
				content: <PageFrame layoutWidth={widthVal}>{isNear(2) ? <Containers /> : null}</PageFrame>,
			},
			{
				id: "smart",
				content: <PageFrame layoutWidth={widthVal}>{isNear(3) ? <Smart /> : null}</PageFrame>,
			},
			{
				id: "monitors",
				content: <PageFrame layoutWidth={widthVal}>{isNear(4) ? <Monitors /> : null}</PageFrame>,
			},
			{
				id: "settings",
				content: <PageFrame layoutWidth={widthVal}>{isNear(5) ? <Settings /> : null}</PageFrame>,
			},
		]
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
