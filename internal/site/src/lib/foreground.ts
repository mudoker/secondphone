import { atom } from "nanostores"

const readForeground = () => typeof document === "undefined" || document.visibilityState === "visible"

/**
 * Single source of truth for "is the app on screen right now".
 * False as soon as the user leaves the PWA (app switch, Home, Lock Screen, tab hidden, bfcache).
 * Every timer, animation frame, realtime stream and keep-awake assertion subscribes to this
 * and fully stops while hidden, then resumes when the app is reopened.
 */
export const $appForeground = atom<boolean>(readForeground())

let bound = false

/** Bind global lifecycle listeners once (idempotent) */
export function bindForegroundLifecycle() {
	if (bound || typeof document === "undefined") return
	bound = true

	const apply = (next: boolean) => {
		if ($appForeground.get() === next) return
		$appForeground.set(next)
		// CSS hook: pauses every running CSS animation / transition while backgrounded
		document.documentElement.dataset.appHidden = next ? "false" : "true"
	}

	document.documentElement.dataset.appHidden = readForeground() ? "false" : "true"

	document.addEventListener("visibilitychange", () => apply(document.visibilityState === "visible"))
	// iOS Safari / PWA may skip visibilitychange when freezing a page: pagehide / pageshow are the reliable signals
	window.addEventListener("pagehide", () => apply(false))
	window.addEventListener("pageshow", () => apply(document.visibilityState === "visible"))
}
