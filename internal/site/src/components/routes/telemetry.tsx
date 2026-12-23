import { useLingui } from "@lingui/react/macro"
import { useStore } from "@nanostores/react"
import {
	ActivityIcon,
	ContainerIcon,
	CpuIcon,
	HardDriveIcon,
	MemoryStickIcon,
	NetworkIcon,
	ThermometerIcon,
} from "lucide-react"
import { memo, useEffect, useId, useMemo } from "react"
import { GpuIcon } from "@/components/ui/icons"
import { SystemStatus } from "@/lib/enums"
import { $chartTime, $liveWindow, $systems, $systemsLoaded, LIVE_WINDOWS, setLiveWindow } from "@/lib/stores"
import { cn, formatBytes, secondsToUptimeString, toFixedFloat } from "@/lib/utils"
import type { ChartData, ContainerStats, GPUData } from "@/types"
import { ContainerCpuChart, CpuChart } from "./system/charts/cpu-charts"
import { ExtraFsCharts, RootDiskCharts } from "./system/charts/disk-charts"
import { GpuCharts, GpuPowerChart } from "./system/charts/gpu-charts"
import { LoadAverageChart } from "./system/charts/load-average-chart"
import { ContainerMemoryChart, MemoryChart, SwapChart } from "./system/charts/memory-charts"
import { BandwidthChart, ContainerNetworkChart } from "./system/charts/network-charts"
import { BatteryChart, FanChart, TemperatureChart } from "./system/charts/sensor-charts"
import { TcpConnectionsChart } from "./system/charts/tcp-connections-chart"
import { WiFiChart } from "./system/charts/wifi-chart"
import { useSystemData } from "./system/use-system-data"

export type TelemetrySection = "core" | "memory" | "io" | "thermal" | "gpu" | "apps"

function toTimestampMs(created: string | number | null | undefined): number {
	if (typeof created === "number") return created
	if (typeof created === "string") return Number(new Date(created))
	return 0
}

/** Slice a live sample array by timestamp while keeping 1 lead-in sample so charts enter flush on the left edge */
function sliceRollingWindow<T extends { created?: string | number | null }>(data: T[], windowSeconds: number): T[] {
	if (data.length <= 1) return data
	const lastMs = toTimestampMs(data[data.length - 1].created)
	if (!lastMs) return data
	const cutoff = lastMs - windowSeconds * 1000
	const first = data.findIndex((item) => toTimestampMs(item.created) >= cutoff)
	return first <= 1 ? data : data.slice(first - 1)
}

const SECTION_META: Record<TelemetrySection, { title: string; icon: React.ElementType }> = {
	core: { title: "Core & CPU", icon: CpuIcon },
	memory: { title: "Memory & Swap", icon: MemoryStickIcon },
	io: { title: "Network & Disk", icon: NetworkIcon },
	thermal: { title: "Thermal & Power", icon: ThermometerIcon },
	gpu: { title: "Graphics & GPU", icon: GpuIcon },
	apps: { title: "Apps & Workloads", icon: ContainerIcon },
}

/** Per-thread CPU sparkline grid (all logical threads T0..Tn, lightweight inline SVGs) */
const ThreadSpark = memo(function ThreadSpark({ samples }: { samples: number[] }) {
	const gradId = useId()
	const pts = samples.length >= 2 ? samples : [samples[0] ?? 0, samples[0] ?? 0]
	const w = 64
	const h = 22
	const padX = 2
	const padY = 2
	const maxVal = Math.max(25, ...pts)
	const stepX = (w - padX * 2) / (pts.length - 1)
	const coords = pts.map(
		(v, i) =>
			[padX + i * stepX, padY + (h - padY * 2) - (Math.max(0, Math.min(maxVal, v)) / maxVal) * (h - padY * 2)] as const
	)
	const line = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")
	const area = `${line} L${w - padX},${h} L${padX},${h} Z`
	const latest = pts[pts.length - 1] ?? 0
	const stroke = latest >= 85 ? "#d46a5a" : latest >= 60 ? "#d8c39e" : "rgba(245, 244, 240, 0.72)"

	return (
		<svg viewBox={`0 0 ${w} ${h}`} className="h-5 w-full" aria-hidden="true">
			<defs>
				<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor={stroke} stopOpacity="0.2" />
					<stop offset="100%" stopColor={stroke} stopOpacity="0" />
				</linearGradient>
			</defs>
			<path d={area} fill={`url(#${gradId})`} />
			<path d={line} fill="none" stroke={stroke} strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
		</svg>
	)
})

const CpuThreadsGrid = memo(function CpuThreadsGrid({ systemStats }: { systemStats: ChartData["systemStats"] }) {
	const threads = useMemo(() => {
		const latestCpus = systemStats.at(-1)?.stats?.cpus
		if (!latestCpus?.length) return []
		return latestCpus.map((val, idx) => ({
			idx,
			val,
			samples: systemStats.map((r) => r.stats?.cpus?.[idx] ?? 0),
		}))
	}, [systemStats])

	if (!threads.length) return null

	return (
		<section className="rounded-2xl border border-white/[0.07] bg-[#070709] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:px-4">
			<div className="mb-2.5 flex items-center justify-between">
				<h3 className="text-xs font-medium uppercase tracking-[0.12em] text-foreground/90">CPU Threads</h3>
				<span className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground/60 tabular-nums">
					{threads.length} threads
				</span>
			</div>
			<div className="grid grid-cols-2 gap-2 landscape:grid-cols-4 sm:grid-cols-4">
				{threads.map((t) => (
					<div key={t.idx} className="rounded-xl border border-white/[0.05] bg-[#050507] px-2.5 py-2 overflow-hidden">
						<div className="mb-1 flex items-center justify-between text-[10px] tabular-nums">
							<span className="font-medium uppercase tracking-[0.1em] text-muted-foreground/70">T{t.idx}</span>
							<span className="text-[#f5f4f0]/90">{Math.round(t.val)}%</span>
						</div>
						<ThreadSpark samples={t.samples} />
					</div>
				))}
			</div>
		</section>
	)
})

/** Memory & Swap breakdown card (fills the Memory slide cleanly even when swap is 0 / disabled) */
const MemoryBreakdownCard = memo(function MemoryBreakdownCard({
	systemStats,
}: {
	systemStats: ChartData["systemStats"]
}) {
	const stats = systemStats.at(-1)?.stats
	if (!stats) return null

	const totalBytes = stats.mem?.[0] ?? (stats.m ? stats.m * 1024 ** 3 : 0)
	const usedBytes = stats.mem?.[1] ?? (stats.mu ? stats.mu * 1024 ** 3 : 0)
	const cacheBytes = stats.mem?.[2] ?? (stats.mb ? stats.mb * 1024 ** 3 : 0)
	const availBytes = Math.max(0, totalBytes - usedBytes - cacheBytes)
	const swapTotalBytes = stats.swap?.[0] ?? (stats.s ? stats.s * 1024 ** 3 : 0)
	const swapUsedBytes = stats.swap?.[1] ?? (stats.su ? stats.su * 1024 ** 3 : 0)

	const fmt = (b: number) => {
		const f = formatBytes(b, false, undefined, false)
		return `${toFixedFloat(f.value, f.value >= 10 ? 1 : 2)} ${f.unit}`
	}

	const rows = [
		{ label: "Active Used", bytes: usedBytes, total: totalBytes, color: "rgba(245, 244, 240, 0.85)" },
		{ label: "Cache & Buffers", bytes: cacheBytes, total: totalBytes, color: "#d8c39e" },
		{ label: "Available", bytes: availBytes, total: totalBytes, color: "rgba(245, 244, 240, 0.28)" },
	]

	return (
		<section className="flex flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#070709] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:px-4 sm:py-3.5">
			<div className="mb-3 flex items-center justify-between">
				<h3 className="text-xs font-medium uppercase tracking-[0.12em] text-foreground/90">Memory Allocation</h3>
				<span className="text-[11px] text-muted-foreground/70 tabular-nums">{totalBytes ? fmt(totalBytes) : "—"}</span>
			</div>

			<div className="space-y-3">
				{rows.map((r) => {
					const pct = r.total > 0 ? Math.min(100, (r.bytes / r.total) * 100) : 0
					return (
						<div key={r.label} className="space-y-1">
							<div className="flex items-center justify-between text-[11px] tabular-nums">
								<span className="text-muted-foreground/80">{r.label}</span>
								<span className="text-[#f5f4f0]/90">
									{fmt(r.bytes)} <span className="text-muted-foreground/55">({Math.round(pct)}%)</span>
								</span>
							</div>
							<div className="h-[3px] w-full overflow-hidden rounded-full bg-white/[0.08]">
								<div
									className="h-full rounded-full transition-[width] duration-500"
									style={{ width: `${Math.max(1, pct)}%`, backgroundColor: r.color }}
								/>
							</div>
						</div>
					)
				})}
			</div>

			<div className="mt-3 flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-[11px] tabular-nums">
				<span className="uppercase tracking-[0.12em] text-muted-foreground/65">Swap</span>
				<span className="text-muted-foreground/85">
					{swapTotalBytes > 0 ? `${fmt(swapUsedBytes)} / ${fmt(swapTotalBytes)}` : "Inactive / Not configured"}
				</span>
			</div>
		</section>
	)
})

/** Lightweight monochrome live usage bars for top running apps/containers (no tables) */
const LiveWorkloadsStrip = memo(function LiveWorkloadsStrip({
	containerData,
}: {
	containerData: ChartData["containerData"]
}) {
	const items = useMemo(() => {
		const latest = containerData.at(-1)
		if (!latest) return []
		const list: { name: string; cpu: number; memMb: number }[] = []
		for (const [key, val] of Object.entries(latest)) {
			if (key === "created" || !val || typeof val !== "object") continue
			const stats = val as ContainerStats
			list.push({
				name: stats.n || key,
				cpu: Number.isFinite(stats.c) ? stats.c : 0,
				memMb: Number.isFinite(stats.m) ? stats.m : 0,
			})
		}
		return list.sort((a, b) => b.memMb - a.memMb || b.cpu - a.cpu).slice(0, 8)
	}, [containerData])

	if (!items.length) return null

	const maxMem = Math.max(1, ...items.map((i) => i.memMb))

	return (
		<section className="rounded-2xl border border-white/[0.07] bg-[#070709] px-3.5 py-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:px-4">
			<div className="mb-2.5 flex items-center justify-between">
				<h3 className="text-xs font-medium uppercase tracking-[0.12em] text-foreground/90">Live App Usage</h3>
				<span className="text-[10px] uppercase tracking-[0.14em] text-muted-foreground/60 tabular-nums">
					{items.length} active
				</span>
			</div>
			<div className="grid grid-cols-1 gap-x-5 gap-y-2 landscape:grid-cols-2 lg:grid-cols-2">
				{items.map((app) => {
					const memPct = Math.max(3, Math.min(100, (app.memMb / maxMem) * 100))
					const memLabel = app.memMb >= 1024 ? `${(app.memMb / 1024).toFixed(2)} GB` : `${Math.round(app.memMb)} MB`
					return (
						<div key={app.name} className="space-y-1">
							<div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
								<span className="truncate font-medium text-[#f5f4f0]/90">{app.name}</span>
								<span className="shrink-0 text-muted-foreground/80">
									{app.cpu.toFixed(1)}% · <span className="text-[#d8c39e]">{memLabel}</span>
								</span>
							</div>
							<div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.08]">
								<div
									className="h-full rounded-full bg-[#f5f4f0]/75 transition-[width] duration-500"
									style={{ width: `${memPct}%` }}
								/>
							</div>
						</div>
					)
				})}
			</div>
		</section>
	)
})

const TelemetryDeck = memo(function TelemetryDeck({
	id,
	section,
	active = true,
}: {
	id: string
	section: TelemetrySection
	active?: boolean
}) {
	const { t } = useLingui()
	const systemData = useSystemData(id, active)

	const {
		system,
		systemStats,
		containerData,
		chartData,
		containerChartConfigs,
		details,
		maxValues,
		isLongerChart,
		showMax,
		dataEmpty,
		isPodman,
		lastGpus,
		hasGpuData,
		hasGpuEnginesData,
		hasGpuPowerData,
	} = systemData

	const meta = SECTION_META[section]
	const SectionIcon = meta.icon
	const liveWindow = useStore($liveWindow)

	// Keep underlying stream in live 1s realtime mode so all window buttons update live
	useEffect(() => {
		if ($chartTime.get() !== "1m") {
			$chartTime.set("1m")
		}
	}, [])

	const windowSeconds = LIVE_WINDOWS.find((w) => w.id === liveWindow)?.seconds ?? 20

	// Slice live 1s buffers by timestamp (keeping 1 lead-in sample so curves fill edge-to-edge)
	const windowedSystemStats = useMemo(
		() => sliceRollingWindow(systemStats, windowSeconds),
		[systemStats, windowSeconds]
	)

	const windowedContainerData = useMemo(
		() => sliceRollingWindow(containerData, windowSeconds),
		[containerData, windowSeconds]
	)

	const windowedChartData = useMemo(
		() => ({
			...chartData,
			systemStats: windowedSystemStats,
			containerData: windowedContainerData,
			windowSeconds,
		}),
		[chartData, windowedSystemStats, windowedContainerData, windowSeconds]
	)

	const windowedSystemData = useMemo(
		() => ({
			...systemData,
			systemStats: windowedSystemStats,
			containerData: windowedContainerData,
			chartData: windowedChartData,
		}),
		[systemData, windowedSystemStats, windowedContainerData, windowedChartData]
	)

	useEffect(() => {
		if (active && system.name) {
			document.title = `${system.name} · ${meta.title} / Second Phone`
		}
	}, [active, system.name, meta.title, t])

	const hasContainers = !!system.info?.cn?.[0] || !!system.info?.cn?.[1] || containerData.length > 0
	const hasGpu = system.info?.g !== undefined || hasGpuData || hasGpuPowerData

	const specsLine = useMemo(() => {
		const parts: string[] = []
		const osName = details?.os_name ?? system.info?.k
		if (osName) parts.push(osName)
		const cpuModel = details?.cpu ?? system.info?.m
		const cores = details?.cores ?? system.info?.c
		if (cpuModel) {
			parts.push(cores ? `${cpuModel} (${cores}C)` : cpuModel)
		} else if (cores) {
			parts.push(`${cores} cores`)
		}
		if (details?.memory) {
			const mem = formatBytes(details.memory, false, undefined, false)
			parts.push(`${toFixedFloat(mem.value, mem.value >= 10 ? 1 : 2)} ${mem.unit}`)
		}
		if (system.info?.u) {
			parts.push(`Up ${secondsToUptimeString(system.info.u)}`)
		}
		return parts.join(" · ")
	}, [details, system.info])

	if (!system.id) {
		return <div className="h-full w-full" />
	}

	const isUp = system.status === SystemStatus.Up
	const isDown = system.status === SystemStatus.Down
	const coreProps = { chartData: windowedChartData, grid: true, dataEmpty, showMax, isLongerChart, maxValues }

	return (
		<div className="flex h-full min-h-0 w-full flex-col gap-2.5 py-0.5">
			{/* Single-row swipe-native cockpit header */}
			<header className="flex shrink-0 flex-col items-stretch gap-2 border-b border-white/[0.07] pb-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
				<div className="min-w-0">
					<div className="flex items-center gap-2">
						<span
							className={cn(
								"inline-flex size-2 shrink-0 rounded-full",
								isUp && "bg-[#d8c39e] shadow-[0_0_8px_rgba(216,195,158,0.55)]",
								isDown && "bg-[#d46a5a]",
								!isUp && !isDown && "bg-muted-foreground/40"
							)}
						/>
						<SectionIcon className="size-3.5 shrink-0 text-[#d8c39e]/80" />
						<h1 className="truncate text-sm font-medium tracking-tight text-[#f5f4f0] sm:text-base">{meta.title}</h1>
						<span className="hidden text-[11px] text-muted-foreground/55 sm:inline">· {system.name}</span>
					</div>
					{specsLine && (
						<p className="mt-0.5 truncate text-[11px] text-muted-foreground/65 tabular-nums">{specsLine}</p>
					)}
				</div>

				{/* Persisted segmented time-window selector (no dropdown) */}
				<div
					data-swipe-ignore="true"
					className="flex shrink-0 items-center gap-0.5 self-start rounded-full border border-white/[0.08] bg-[#08080b] p-0.5 sm:self-auto"
				>
					{LIVE_WINDOWS.map(({ id: winId, label }) => {
						const active = liveWindow === winId
						return (
							<button
								key={winId}
								type="button"
								aria-pressed={active}
								onClick={() => setLiveWindow(winId)}
								className={cn(
									"inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-1 text-[10px] font-medium tabular-nums touch-manipulation transition-[background-color,color,transform] duration-150 active:scale-95 sm:px-2.5 sm:text-[11px]",
									active
										? "bg-white/[0.14] text-[#f5f4f0] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
										: "text-muted-foreground/60 hover:text-foreground/85"
								)}
							>
								{winId === "RT" && (
									<span
										className={cn(
											"size-1.5 rounded-full",
											active ? "bg-[#d8c39e] shadow-[0_0_6px_rgba(216,195,158,0.75)]" : "bg-muted-foreground/40"
										)}
									/>
								)}
								<span>{label}</span>
							</button>
						)
					})}
				</div>
			</header>

			{/* Focused charts & live visual instruments — zero tables */}
			<div className="min-h-0 flex-1 space-y-2.5 overflow-x-hidden overflow-y-auto overscroll-contain pb-2 scrollbar-hide">
				{section === "core" && (
					<>
						<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
							<CpuChart {...coreProps} />
							<LoadAverageChart chartData={windowedChartData} grid dataEmpty={dataEmpty} />
						</div>
						<CpuThreadsGrid systemStats={windowedSystemStats} />
					</>
				)}

				{section === "memory" && (
					<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
						<MemoryChart {...coreProps} />
						<MemoryBreakdownCard systemStats={windowedSystemStats} />
						<SwapChart chartData={windowedChartData} grid dataEmpty={dataEmpty} systemStats={windowedSystemStats} />
					</div>
				)}

				{section === "io" && (
					<>
						<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
							<BandwidthChart {...coreProps} systemStats={windowedSystemStats} />
							<RootDiskCharts systemData={windowedSystemData} />
							<TcpConnectionsChart chartData={windowedChartData} grid dataEmpty={dataEmpty} />
							<WiFiChart system={system} {...coreProps} />
						</div>
						<ExtraFsCharts systemData={windowedSystemData} />
					</>
				)}

				{section === "thermal" && (
					<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
						<TemperatureChart {...coreProps} />
						<FanChart {...coreProps} />
						<BatteryChart system={system} {...coreProps} />
					</div>
				)}

				{section === "gpu" &&
					(hasGpu && lastGpus ? (
						<GpuCharts
							chartData={windowedChartData}
							grid
							dataEmpty={dataEmpty}
							lastGpus={lastGpus as Record<string, GPUData>}
							hasGpuEnginesData={hasGpuEnginesData}
						>
							{hasGpuPowerData && <GpuPowerChart chartData={windowedChartData} grid dataEmpty={dataEmpty} />}
						</GpuCharts>
					) : (
						<div className="flex h-44 items-center justify-center gap-2 text-xs text-muted-foreground/65">
							<HardDriveIcon className="size-4 opacity-50" />
							<span>No GPU telemetry reported by this host.</span>
						</div>
					))}

				{section === "apps" &&
					(hasContainers ? (
						<>
							<LiveWorkloadsStrip containerData={windowedContainerData} />
							<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
								<ContainerCpuChart
									chartData={windowedChartData}
									grid
									dataEmpty={dataEmpty}
									isPodman={isPodman}
									cpuConfig={containerChartConfigs.cpu}
								/>
								<ContainerMemoryChart
									chartData={windowedChartData}
									grid
									dataEmpty={dataEmpty}
									isPodman={isPodman}
									memoryConfig={containerChartConfigs.memory}
								/>
								<ContainerNetworkChart
									chartData={windowedChartData}
									grid
									dataEmpty={dataEmpty}
									isPodman={isPodman}
									networkConfig={containerChartConfigs.network}
								/>
							</div>
						</>
					) : (
						<div className="flex h-44 items-center justify-center gap-2 text-xs text-muted-foreground/65">
							<ActivityIcon className="size-4 opacity-50" />
							<span>No running app workloads detected.</span>
						</div>
					))}
			</div>
		</div>
	)
})

export default memo(function Telemetry({
	section = "core",
	systemId,
	active = true,
}: {
	section?: TelemetrySection
	systemId?: string | null
	active?: boolean
}) {
	const systems = useStore($systems)
	const systemsLoaded = useStore($systemsLoaded)

	const targetSystem = (systemId ? systems.find((s) => s.id === systemId) : null) ?? systems[0] ?? null

	if (!systemsLoaded && !targetSystem) {
		return <div className="h-full w-full" />
	}

	if (!targetSystem) {
		return (
			<div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
				<p className="text-sm font-medium tracking-tight text-[#f5f4f0]/80">No host telemetry available</p>
				<p className="text-xs text-muted-foreground/65">Start the local agent to stream system charts.</p>
			</div>
		)
	}

	return <TelemetryDeck key={`${targetSystem.id}-${section}`} id={targetSystem.id} section={section} active={active} />
})
