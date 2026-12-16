import "./index.css"
import { i18n } from "@lingui/core"
import { I18nProvider } from "@lingui/react"
import { useStore } from "@nanostores/react"
import { DirectionProvider } from "@radix-ui/react-direction"
// import { Suspense, lazy, useEffect, StrictMode } from "react"
import { lazy, memo, Suspense, useCallback, useEffect, useState } from "react"
import ReactDOM from "react-dom/client"
import Navbar from "@/components/navbar.tsx"
import { $router } from "@/components/router.tsx"
import Settings from "@/components/routes/settings/layout.tsx"
import { AppErrorBoundary, ConnectionErrorPage, NotFoundPage } from "@/components/status-pages.tsx"
import { SwipePager } from "@/components/swipe-navigator.tsx"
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
const Proxmox = lazy(() => import("@/components/routes/proxmox.tsx"))
const Smart = lazy(() => import("@/components/routes/smart.tsx"))
const Monitors = lazy(() => import("@/components/routes/monitors.tsx"))
const SystemDetail = lazy(() => import("@/components/routes/system.tsx"))
const CopyToClipboardDialog = lazy(() => import("@/components/copy-to-clipboard.tsx"))
const ActiveAlerts = lazy(() => import("@/components/active-alerts.tsx").then((m) => ({ default: m.ActiveAlerts })))

const App = memo(() => {
	const page = useStore($router)

	useEffect(() => {
		// change auth store on auth change
		const unsubscribeAuth = pb.authStore.onChange(() => {
			$authenticated.set(pb.authStore.isValid)
		})
		// get general info for authenticated users, such as public key and version
		pb.send<BeszelInfo>("/api/beszel/info", {}).then((data) => {
			$publicKey.set(data.key)
			// check for updates if enabled
			if (data.cu && isAdmin()) {
				pb.send<UpdateInfo>("/api/beszel/update", {}).then($newVersion.set)
			}
		})
		// get user settings
		updateUserSettings()
		// need to get system list before alerts
		systemsManager.init()
		systemsManager
			// get current systems list
			.refresh()
			// subscribe to new system updates
			.then(systemsManager.subscribe)
			// get current alerts
			.then(alertManager.refresh)
			// subscribe to new alert updates
			.then(alertManager.subscribe)
		return () => {
			unsubscribeAuth()
			alertManager.unsubscribe()
			systemsManager.unsubscribe()
		}
	}, [])

	if (!page) {
		return <NotFoundPage />
	} else if (page.route === "home" || page.route === "desk") {
		return <Home />
	} else if (page.route === "system") {
		return <SystemDetail id={page.params.id} />
	} else if (page.route === "containers") {
		return <Containers />
	} else if (page.route === "proxmox") {
		return <Proxmox />
	} else if (page.route === "smart") {
		return <Smart />
	} else if (page.route === "monitors") {
		return <Monitors />
	} else if (page.route === "settings") {
		return <Settings />
	}
})

const Layout = () => {
	const authenticated = useStore($authenticated)
	const copyContent = useStore($copyContent)
	const direction = useStore($direction)
	const page = useStore($router)
	const { layoutWidth } = useStore($userSettings, { keys: ["layoutWidth"] })
	const [connectError, setConnectError] = useState<string | null>(null)
	const [retrying, setRetrying] = useState(false)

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

		const id = window.setInterval(checkUpdate, 45_000)
		document.addEventListener("visibilitychange", checkUpdate)
		return () => {
			window.clearInterval(id)
			document.removeEventListener("visibilitychange", checkUpdate)
		}
	}, [])

	return (
		<DirectionProvider dir={direction}>
			{!authenticated ? (
				connectError ? (
					<ConnectionErrorPage message={connectError} retrying={retrying} onRetry={tryAutoAuth} />
				) : (
					<div className="min-h-dvh w-screen bg-black" />
				)
			) : (
				<SwipePager
					deskPane={
						<Suspense>
							<Desk />
						</Suspense>
					}
					adminPane={
						<div
							style={{ "--container": `${layoutWidth ?? defaultLayoutWidth}px` } as React.CSSProperties}
							className="min-h-dvh bg-background pt-[env(safe-area-inset-top)] pb-[max(1.5rem,env(safe-area-inset-bottom))] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
						>
							<div className="container">
								<Navbar />
							</div>
							<div className="container relative">
								<Suspense>
									<ActiveAlerts className="mb-4" />
								</Suspense>
								<div key={page?.route === "desk" ? "home" : page?.route} className="app-page-enter">
									<App />
								</div>
								{copyContent && (
									<Suspense>
										<CopyToClipboardDialog content={copyContent} />
									</Suspense>
								)}
							</div>
						</div>
					}
				/>
			)}
		</DirectionProvider>
	)
}

const I18nApp = () => {
	useEffect(() => {
		// Activate a locale so I18nProvider can mount App and load the account settings.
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

ReactDOM.createRoot(document.getElementById("app") as HTMLElement).render(
	// strict mode in dev mounts / unmounts components twice
	// and breaks the clipboard dialog
	//<StrictMode>
	<I18nApp />
	//</StrictMode>
)
