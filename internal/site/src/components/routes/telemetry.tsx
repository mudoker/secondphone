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
import { memo, useEffect, useMemo } from "react"
import ChartTimeSelect from "@/components/charts/chart-time-select"
import { GpuIcon } from "@/components/ui/icons"
import { SystemStatus } from "@/lib/enums"
import { $systems, $systemsLoaded } from "@/lib/stores"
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

const SECTION_META: Record<TelemetrySection, { title: string; icon: React.ElementType }> = {
	core: { title: "Core & CPU", icon: CpuIcon },
	memory: { title: "Memory & Swap", icon: MemoryStickIcon },
	io: { title: "Network & Disk", icon: NetworkIcon },
	thermal: { title: "Thermal & Power", icon: ThermometerIcon },
	gpu: { title: "Graphics & GPU", icon: GpuIcon },
	apps: { title: "Apps & Workloads", icon: ContainerIcon },
}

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

const TelemetryDeck = memo(function TelemetryDeck({ id, section }: { id: string; section: TelemetrySection }) {
	const { t } = useLingui()
	const systemData = useSystemData(id)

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

	useEffect(() => {
		if (system.name) {
			document.title = `${system.name} · ${meta.title} / Second Phone`
		}
	}, [system.name, meta.title, t])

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
	const coreProps = { chartData, grid: true, dataEmpty, showMax, isLongerChart, maxValues }

	return (
		<div className="flex h-full min-h-0 w-full flex-col gap-3 py-1">
			{/* Single-row swipe-native cockpit header */}
			<header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] pb-2.5">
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

				<div className="shrink-0">
					<ChartTimeSelect className="h-8 w-28 text-xs" agentVersion={chartData.agentVersion} />
				</div>
			</header>

			{/* Focused charts & live visual instruments — zero tables */}
			<div className="min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain pb-14 scrollbar-hide">
				{section === "core" && (
					<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
						<CpuChart {...coreProps} />
						<LoadAverageChart chartData={chartData} grid dataEmpty={dataEmpty} />
					</div>
				)}

				{section === "memory" && (
					<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
						<MemoryChart {...coreProps} />
						<SwapChart chartData={chartData} grid dataEmpty={dataEmpty} systemStats={systemStats} />
					</div>
				)}

				{section === "io" && (
					<>
						<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
							<BandwidthChart {...coreProps} systemStats={systemStats} />
							<RootDiskCharts systemData={systemData} />
							<TcpConnectionsChart chartData={chartData} grid dataEmpty={dataEmpty} />
							<WiFiChart system={system} {...coreProps} />
						</div>
						<ExtraFsCharts systemData={systemData} />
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
							chartData={chartData}
							grid
							dataEmpty={dataEmpty}
							lastGpus={lastGpus as Record<string, GPUData>}
							hasGpuEnginesData={hasGpuEnginesData}
						>
							{hasGpuPowerData && <GpuPowerChart chartData={chartData} grid dataEmpty={dataEmpty} />}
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
							<LiveWorkloadsStrip containerData={containerData} />
							<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
								<ContainerCpuChart
									chartData={chartData}
									grid
									dataEmpty={dataEmpty}
									isPodman={isPodman}
									cpuConfig={containerChartConfigs.cpu}
								/>
								<ContainerMemoryChart
									chartData={chartData}
									grid
									dataEmpty={dataEmpty}
									isPodman={isPodman}
									memoryConfig={containerChartConfigs.memory}
								/>
								<ContainerNetworkChart
									chartData={chartData}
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
}: {
	section?: TelemetrySection
	systemId?: string | null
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

	return <TelemetryDeck key={`${targetSystem.id}-${section}`} id={targetSystem.id} section={section} />
})
