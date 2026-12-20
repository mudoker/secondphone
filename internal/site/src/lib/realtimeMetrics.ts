import { atom } from "nanostores"
import { makeContainerPoint, makePvePoint } from "@/components/routes/system/chart-data"
import type { ChartData, ContainerStatsRecord, PveGuestStats, SystemStats, SystemStatsRecord } from "@/types"

const MAX_RT_POINTS = 305 // 5 minutes of live 1s data + lead-in samples so 5m window fills edge-to-edge

export interface RealtimeSystemBuffer {
	systemStats: SystemStatsRecord[]
	containerData: ChartData["containerData"]
	pveData: ChartData["containerData"]
	updatedAt: number
}

const EMPTY_BUFFER: RealtimeSystemBuffer = {
	systemStats: [],
	containerData: [],
	pveData: [],
	updatedAt: 0,
}

/**
 * Single shared in-memory realtime telemetry store per system ID.
 * Populated by the single rt_metrics SSE stream in systemsManager so swiping
 * across Core, Memory, Net/Disk, Thermal, GPU, and Apps never resets charts
 * or creates duplicate SSE subscriptions.
 */
export const $realtimeBuffers = atom<Record<string, RealtimeSystemBuffer>>({})

export function getRealtimeBuffer(systemId: string): RealtimeSystemBuffer {
	return $realtimeBuffers.get()[systemId] ?? EMPTY_BUFFER
}

export function pushRealtimeSample(
	systemId: string,
	data: {
		stats?: SystemStats
		container?: ContainerStatsRecord[]
		pve?: PveGuestStats[]
	}
) {
	if (!data.stats) return
	const now = Date.now()
	const prev = $realtimeBuffers.get()[systemId] ?? EMPTY_BUFFER

	const statsPoint = { created: now, stats: data.stats } as SystemStatsRecord
	const nextStats =
		prev.systemStats.length >= MAX_RT_POINTS
			? [...prev.systemStats.slice(-(MAX_RT_POINTS - 1)), statsPoint]
			: [...prev.systemStats, statsPoint]

	let nextContainers = prev.containerData
	if (data.container && data.container.length > 0) {
		const pt = makeContainerPoint(now, data.container as unknown as ContainerStatsRecord["stats"])
		nextContainers =
			prev.containerData.length >= MAX_RT_POINTS
				? [...prev.containerData.slice(-(MAX_RT_POINTS - 1)), pt]
				: [...prev.containerData, pt]
	}

	let nextPve = prev.pveData
	if (data.pve?.length || prev.pveData.length > 0) {
		const pt = makePvePoint(now, data.pve ?? [])
		nextPve =
			prev.pveData.length >= MAX_RT_POINTS ? [...prev.pveData.slice(-(MAX_RT_POINTS - 1)), pt] : [...prev.pveData, pt]
	}

	$realtimeBuffers.set({
		...$realtimeBuffers.get(),
		[systemId]: {
			systemStats: nextStats,
			containerData: nextContainers,
			pveData: nextPve,
			updatedAt: now,
		},
	})
}
