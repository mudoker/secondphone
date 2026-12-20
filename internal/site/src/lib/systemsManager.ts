/** biome-ignore-all lint/suspicious/noAssignInExpressions: it's fine :) */
import type { PreinitializedMapStore } from "nanostores"
import { pb } from "@/lib/api"
import { $appForeground } from "@/lib/foreground"
import { pushRealtimeSample } from "@/lib/realtimeMetrics"
import {
	$allSystemsById,
	$allSystemsByName,
	$downSystems,
	$pausedSystems,
	$systemsLoaded,
	$upSystems,
} from "@/lib/stores"
import type { ContainerStatsRecord, PveGuestStats, SystemInfo, SystemRecord, SystemStats } from "@/types"
import { SystemStatus } from "./enums"

const getCollection = () => pb.collection<SystemRecord>("systems")
const FIELDS_DEFAULT = "id,name,host,port,info,status"

let initialized = false
// biome-ignore lint/suspicious/noConfusingVoidType: typescript rocks
let unsub: (() => void) | undefined | void
const rtUnsubs = new Map<string, () => void>()
const rtLastPush = new Map<string, number>()
let visibilityBound = false
const rtPauseReasons = new Set<string>()
let deepSleepMode = false
let lastRtMessageAt = 0
let watchdogTimer: number | undefined
let streamGen = 0
let reconnecting = false

const MAX_RT_SYSTEMS = 4
const RT_THROTTLE_MS = 1000
const WATCHDOG_INTERVAL_MS = 8000
const STALE_THRESHOLD_MS = 8000

function stopWatchdog() {
	if (watchdogTimer !== undefined) {
		window.clearInterval(watchdogTimer)
		watchdogTimer = undefined
	}
}

function startWatchdog() {
	if (typeof window === "undefined" || watchdogTimer !== undefined) return
	if (deepSleepMode || rtPauseReasons.size > 0 || !$appForeground.get()) return
	watchdogTimer = window.setInterval(() => {
		if (deepSleepMode || rtPauseReasons.size > 0 || !$appForeground.get()) {
			stopWatchdog()
			return
		}
		const hasUp = Object.keys($upSystems.get()).length > 0
		const stale = lastRtMessageAt > 0 && performance.now() - lastRtMessageAt > STALE_THRESHOLD_MS
		const missingStream = !hasUp || rtUnsubs.size === 0
		if (stale || missingStream) {
			void forceReconnect()
		}
	}, WATCHDOG_INTERVAL_MS)
}

/** Tear down dead SSE state, silently re-auth, refresh systems, and resubscribe cleanly */
export async function forceReconnect() {
	if (reconnecting || deepSleepMode || !$appForeground.get()) return
	reconnecting = true
	const gen = ++streamGen
	lastRtMessageAt = performance.now()
	try {
		stopRealtimeMetrics()
		unsub = unsub?.()
		await pb.realtime.unsubscribe().catch(() => {})
		if (gen !== streamGen || deepSleepMode || !$appForeground.get()) return
		await pb
			.collection("users")
			.authRefresh({ requestKey: null })
			.catch(() => {})
		if (gen !== streamGen || deepSleepMode || !$appForeground.get()) return
		await refresh()
		if (gen !== streamGen || deepSleepMode || !$appForeground.get()) return
		await subscribe()
	} finally {
		if (gen === streamGen) {
			reconnecting = false
		}
	}
}

/** Pause 1s rt_metrics stream for a specific reason (e.g. "desk-dimmed", "settings") without clobbering others */
export function setRealtimePaused(reason: string, paused: boolean) {
	const had = rtPauseReasons.has(reason)
	if (had === paused) return
	if (paused) rtPauseReasons.add(reason)
	else rtPauseReasons.delete(reason)
	syncRealtimeMetrics()
}

/** Pause 1s rt_metrics stream in dimmed AOD and optionally close all SSE sockets during OLED blackout */
export function setRealtimeLowPower(enabled: boolean, blackout = false) {
	const changedPause = rtPauseReasons.has("desk-dimmed") !== enabled
	const changedSleep = deepSleepMode !== blackout
	if (!changedPause && !changedSleep) return
	if (enabled) rtPauseReasons.add("desk-dimmed")
	else rtPauseReasons.delete("desk-dimmed")
	deepSleepMode = blackout
	const gen = ++streamGen

	if (blackout) {
		// Full Wi-Fi radio sleep during pure #000000 OLED blackout: zero open SSE sockets
		reconnecting = false
		unsubscribe()
		pb.realtime.unsubscribe().catch(() => {})
		return
	}
	if (changedSleep && !blackout && $appForeground.get()) {
		// Re-open systems + rt_metrics streams cleanly on 1-tap wake without racing prior unsubscribe
		reconnecting = false
		void pb.realtime
			.unsubscribe()
			.catch(() => {})
			.then(() => {
				if (gen !== streamGen || deepSleepMode || !$appForeground.get()) return
				return refresh().then(subscribe)
			})
			.catch(() => {})
		return
	}
	syncRealtimeMetrics()
}

function stopRealtimeMetrics() {
	stopWatchdog()
	for (const fn of rtUnsubs.values()) {
		try {
			fn()
		} catch {}
	}
	rtUnsubs.clear()
}

function syncRealtimeMetrics() {
	if (deepSleepMode || rtPauseReasons.size > 0 || !$appForeground.get()) {
		stopRealtimeMetrics()
		return
	}
	startWatchdog()
	const upIds = Object.keys($upSystems.get()).slice(0, MAX_RT_SYSTEMS)
	const desired = new Set(upIds)

	// Unsubscribe removed or down systems
	for (const [id, fn] of rtUnsubs.entries()) {
		if (!desired.has(id)) {
			try {
				fn()
			} catch {}
			rtUnsubs.delete(id)
		}
	}

	// Subscribe to live 1s rt_metrics stream (zero SQLite writes on hub)
	for (const id of desired) {
		if (rtUnsubs.has(id)) continue
		let active = true
		rtUnsubs.set(id, () => {
			active = false
		})
		pb.realtime
			.subscribe(
				"rt_metrics",
				(data: {
					info?: SystemInfo
					stats?: SystemStats
					container?: ContainerStatsRecord[]
					pve?: PveGuestStats[]
				}) => {
					if (!active || !data) return
					lastRtMessageAt = performance.now()
					// Feed the shared 300s telemetry buffer for all charts (Core, Memory, GPU, Apps, etc.)
					if (data.stats) {
						pushRealtimeSample(id, data)
					}
					if (!data.info) return
					const now = performance.now()
					const last = rtLastPush.get(id) ?? 0
					if (now - last < RT_THROTTLE_MS) return
					rtLastPush.set(id, now)

					const existing = $allSystemsById.get()[id]
					if (!existing) return
					update({
						...existing,
						info: { ...existing.info, ...data.info },
					})
				},
				{ query: { system: id } }
			)
			.then((unsubFn) => {
				if (!active) {
					unsubFn()
					return
				}
				rtUnsubs.set(id, () => {
					active = false
					unsubFn()
				})
			})
			.catch(() => {
				rtUnsubs.delete(id)
			})
	}
}

/** Initialize the systems manager and set up listeners */
export function init() {
	if (initialized) {
		return
	}
	initialized = true

	// sync system stores on change
	$allSystemsById.listen((newSystems, oldSystems, changedKey) => {
		const oldSystem = oldSystems[changedKey]
		const newSystem = newSystems[changedKey]

		// if system is undefined (deleted), remove it from the stores
		if (oldSystem && !newSystem?.id) {
			removeFromStore(oldSystem, $upSystems)
			removeFromStore(oldSystem, $downSystems)
			removeFromStore(oldSystem, $pausedSystems)
			removeFromStore(oldSystem, $allSystemsById)
		}

		if (!newSystem) {
			return
		}

		const newStatus = newSystem.status
		if (newStatus === SystemStatus.Up) {
			$upSystems.setKey(newSystem.id, newSystem)
			removeFromStore(newSystem, $downSystems)
			removeFromStore(newSystem, $pausedSystems)
		} else if (newStatus === SystemStatus.Down) {
			$downSystems.setKey(newSystem.id, newSystem)
			removeFromStore(newSystem, $upSystems)
			removeFromStore(newSystem, $pausedSystems)
		} else if (newStatus === SystemStatus.Paused) {
			$pausedSystems.setKey(newSystem.id, newSystem)
			removeFromStore(newSystem, $upSystems)
			removeFromStore(newSystem, $downSystems)
		} else if (newStatus === SystemStatus.Pending) {
			removeFromStore(newSystem, $upSystems)
			removeFromStore(newSystem, $downSystems)
			removeFromStore(newSystem, $pausedSystems)
		}
	})
}

/** Fetch systems from collection */
async function fetchSystems(): Promise<SystemRecord[]> {
	try {
		return await getCollection().getFullList({ sort: "+name", fields: FIELDS_DEFAULT })
	} catch (error) {
		console.error("Failed to fetch systems:", error)
		return []
	}
}

/** Makes sure the system has valid info object and throws if not */
function validateSystemInfo(system: SystemRecord) {
	if (!("cpu" in system.info)) {
		throw new Error(`${system.name} has no CPU info`)
	}
}

/** Add system to both name and ID stores */
export function add(system: SystemRecord) {
	try {
		validateSystemInfo(system)
		$allSystemsByName.setKey(system.name, system)
		$allSystemsById.setKey(system.id, system)
	} catch (error) {
		console.error(error)
	}
}

/** Update system in stores */
export function update(system: SystemRecord) {
	try {
		validateSystemInfo(system)
		// if name changed, make sure old name is removed from the name store
		const oldName = $allSystemsById.get()[system.id]?.name
		if (oldName !== system.name) {
			$allSystemsByName.setKey(oldName, undefined as unknown as SystemRecord)
		}
		add(system)
	} catch (error) {
		console.error(error)
	}
}

/** Remove system from stores */
export function remove(system: SystemRecord) {
	removeFromStore(system, $allSystemsByName)
	removeFromStore(system, $allSystemsById)
	removeFromStore(system, $upSystems)
	removeFromStore(system, $downSystems)
	removeFromStore(system, $pausedSystems)
}

/** Remove system from specific store */
function removeFromStore(system: SystemRecord, store: PreinitializedMapStore<Record<string, SystemRecord>>) {
	const key = store === $allSystemsByName ? system.name : system.id
	store.setKey(key, undefined as unknown as SystemRecord)
}

/** Action functions for subscription */
const actionFns: Record<string, (system: SystemRecord) => void> = {
	create: add,
	update: update,
	delete: remove,
}

/** Subscribe to real-time system updates from the collection */
export async function subscribe() {
	try {
		unsub = await getCollection().subscribe("*", ({ action, record }) => actionFns[action]?.(record), {
			fields: FIELDS_DEFAULT,
		})
	} catch (error) {
		console.error("Failed to subscribe to systems collection:", error)
	}
	if (!visibilityBound && typeof document !== "undefined") {
		visibilityBound = true
		$appForeground.listen(() => syncRealtimeMetrics())
		$upSystems.listen(() => syncRealtimeMetrics())
		window.addEventListener("online", () => {
			if (!deepSleepMode && $appForeground.get()) {
				void forceReconnect()
			}
		})
	}
	syncRealtimeMetrics()
}

/** Refresh all systems with latest data from the hub */
export async function refresh() {
	try {
		const records = await fetchSystems()
		for (const record of records) {
			add(record)
		}
	} catch (error) {
		console.error("Failed to refresh systems:", error)
	} finally {
		$systemsLoaded.set(true)
	}
}

/** Unsubscribe from real-time system updates */
export const unsubscribe = () => {
	stopRealtimeMetrics()
	unsub = unsub?.()
}
