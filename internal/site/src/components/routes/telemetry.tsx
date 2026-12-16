import { useLingui } from "@lingui/react/macro"
import { useStore } from "@nanostores/react"
import { ActivityIcon, ContainerIcon, CpuIcon, HardDriveIcon, NetworkIcon, ThermometerIcon } from "lucide-react"
import { memo, useEffect, useMemo, useState } from "react"
import ChartTimeSelect from "@/components/charts/chart-time-select"
import { GpuIcon } from "@/components/ui/icons"
import { SystemStatus } from "@/lib/enums"
import { $systems, $systemsLoaded } from "@/lib/stores"
import { cn, formatBytes, secondsToUptimeString, toFixedFloat } from "@/lib/utils"
import type { GPUData } from "@/types"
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

type TelemetrySection = "core" | "network" | "thermal" | "gpu" | "containers" | "all"

const TelemetryDeck = memo(function TelemetryDeck({ id }: { id: string }) {
	const { t } = useLingui()
	const systemData = useSystemData(id)
	const [section, setSection] = useState<TelemetrySection>("core")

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

	useEffect(() => {
		if (system.name) {
			document.title = `${system.name} · ${t`Telemetry`} / Second Phone`
		}
	}, [system.name, t])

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

	const pills: { id: TelemetrySection; label: string; icon: React.ElementType; show: boolean }[] = [
		{ id: "core", label: "Core", icon: CpuIcon, show: true },
		{ id: "network", label: "Net & Disk", icon: NetworkIcon, show: true },
		{ id: "thermal", label: "Thermal", icon: ThermometerIcon, show: true },
		{ id: "gpu", label: "GPU", icon: GpuIcon, show: hasGpu },
		{ id: "containers", label: "Workloads", icon: ContainerIcon, show: hasContainers },
		{ id: "all", label: "All", icon: ActivityIcon, show: true },
	]

	return (
		<div className="flex h-full min-h-0 w-full flex-col gap-3 py-1">
			{/* Compact quiet-luxury cockpit header */}
			<header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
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
						<h1 className="truncate text-sm font-medium tracking-tight text-[#f5f4f0] sm:text-base">{system.name}</h1>
						<span className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground/55">
							Telemetry
						</span>
					</div>
					{specsLine && (
						<p className="mt-0.5 truncate text-[11px] text-muted-foreground/70 tabular-nums">{specsLine}</p>
					)}
				</div>

				<div className="flex shrink-0 items-center gap-2">
					<div
						data-swipe-ignore="true"
						className="flex items-center gap-0.5 overflow-x-auto rounded-full border border-white/[0.07] bg-[#08080b] p-0.5 scrollbar-hide"
					>
						{pills
							.filter((p) => p.show)
							.map(({ id: pillId, label, icon: Icon }) => (
								<button
									key={pillId}
									type="button"
									onClick={() => setSection(pillId)}
									className={cn(
										"inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap touch-manipulation transition-colors",
										section === pillId
											? "bg-white/[0.11] text-[#f5f4f0] shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
											: "text-muted-foreground/70 hover:text-foreground"
									)}
								>
									<Icon className="size-3 opacity-75" />
									<span>{label}</span>
								</button>
							))}
					</div>
					<ChartTimeSelect className="h-8 w-28 text-xs" agentVersion={chartData.agentVersion} />
				</div>
			</header>

			{/* Pure charts & telemetry instruments — zero tables */}
			<div className="min-h-0 flex-1 space-y-3 overflow-x-hidden overflow-y-auto overscroll-contain pb-14 scrollbar-hide">
				{(section === "core" || section === "all") && (
					<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
						<CpuChart {...coreProps} />
						<MemoryChart {...coreProps} />
						<LoadAverageChart chartData={chartData} grid dataEmpty={dataEmpty} />
						<SwapChart chartData={chartData} grid dataEmpty={dataEmpty} systemStats={systemStats} />
					</div>
				)}

				{(section === "network" || section === "all") && (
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

				{(section === "thermal" || section === "all") && (
					<div className="grid grid-cols-1 gap-3 landscape:grid-cols-2 lg:grid-cols-2">
						<TemperatureChart {...coreProps} />
						<FanChart {...coreProps} />
						<BatteryChart system={system} {...coreProps} />
					</div>
				)}

				{hasGpu && (section === "gpu" || section === "all") && lastGpus && (
					<GpuCharts
						chartData={chartData}
						grid
						dataEmpty={dataEmpty}
						lastGpus={lastGpus as Record<string, GPUData>}
						hasGpuEnginesData={hasGpuEnginesData}
					>
						{hasGpuPowerData && <GpuPowerChart chartData={chartData} grid dataEmpty={dataEmpty} />}
					</GpuCharts>
				)}

				{hasContainers && (section === "containers" || section === "all") && (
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
				)}

				{!hasGpu && section === "gpu" && (
					<div className="flex h-40 items-center justify-center gap-2 text-xs text-muted-foreground/65">
						<HardDriveIcon className="size-4 opacity-50" />
						<span>No GPU telemetry reported by this host.</span>
					</div>
				)}
			</div>
		</div>
	)
})

export default memo(function Telemetry({ systemId }: { systemId?: string | null }) {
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

	return <TelemetryDeck key={targetSystem.id} id={targetSystem.id} />
})
