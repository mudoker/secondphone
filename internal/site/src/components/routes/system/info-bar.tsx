import { plural } from "@lingui/core/macro"
import { useLingui } from "@lingui/react/macro"
import {
	AppleIcon,
	ChevronLeftIcon,
	ChevronRightSquareIcon,
	ClockArrowUp,
	CpuIcon,
	GlobeIcon,
	MemoryStickIcon,
	MonitorIcon,
} from "lucide-react"
import { useMemo } from "react"
import ChartTimeSelect from "@/components/charts/chart-time-select"
import { $router, navigate } from "@/components/router"
import { getPagePath } from "@nanostores/router"
import { getDistro } from "@/components/ui/distro-icons"
import { ActionsButton } from "@/components/system-actions-button"
import { FreeBsdIcon, TuxIcon, WebSocketIcon, WindowsIcon } from "@/components/ui/icons"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ConnectionType, connectionTypeLabels, Os, SystemStatus } from "@/lib/enums"
import { cn, formatBytes, getHostDisplayValue, secondsToUptimeString, toFixedFloat } from "@/lib/utils"
import type { ChartData, ChartSync, SystemDetailsRecord, SystemRecord } from "@/types"
import { ViewMenu } from "./view-menu"

export default function InfoBar({
	system,
	chartData,
	grid,
	setGrid,
	displayMode,
	setDisplayMode,
	chartSync,
	setChartSync,
	details,
}: {
	system: SystemRecord
	chartData: ChartData
	grid: boolean
	setGrid: (grid: boolean) => void
	displayMode: "default" | "tabs"
	setDisplayMode: (mode: "default" | "tabs") => void
	chartSync: ChartSync
	setChartSync: (mode: ChartSync) => void
	details: SystemDetailsRecord | null
}) {
	const { t } = useLingui()

	// values for system info bar - use details with fallback to system.info
	const systemInfo = useMemo(() => {
		if (!system.info) {
			return []
		}

		// Use details if available, otherwise fall back to system.info
		const hostname = details?.hostname ?? system.info.h
		const kernel = details?.kernel ?? system.info.k
		const cores = details?.cores ?? system.info.c
		const threads = details?.threads ?? system.info.t ?? 0
		const cpuModel = details?.cpu ?? system.info.m
		const sockets = details?.sockets ?? 0
		const os = details?.os ?? system.info.os ?? Os.Linux
		const osName = details?.os_name
		const arch = details?.arch
		const memory = details?.memory

		const osInfo = {
			[Os.Linux]: {
				Icon: getDistro(osName)?.Icon ?? TuxIcon,
				// show kernel in tooltip if os name is available, otherwise show the kernel
				value: osName || kernel,
				label: osName ? kernel : undefined,
			},
			[Os.Darwin]: {
				Icon: AppleIcon,
				value: osName || `macOS ${kernel}`,
			},
			[Os.Windows]: {
				Icon: WindowsIcon,
				value: osName || kernel,
				label: osName ? kernel : undefined,
			},
			[Os.FreeBSD]: {
				Icon: FreeBsdIcon,
				value: osName || kernel,
				label: osName ? kernel : undefined,
			},
		}

		const info = [
			{ value: getHostDisplayValue(system), Icon: GlobeIcon },
			{
				value: hostname,
				Icon: MonitorIcon,
				label: "Hostname",
				// hide if hostname is same as host or name
				hide: hostname === system.host || hostname === system.name,
			},
			{ value: secondsToUptimeString(system.info.u), Icon: ClockArrowUp, label: t`Uptime`, hide: !system.info.u },
			osInfo[os],
			{
				// 0 means the agent did not report a socket count
				value: sockets > 1 ? `${sockets}x ${cpuModel}` : cpuModel,
				Icon: CpuIcon,
				hide: !cpuModel,
				label: `${plural(cores, { one: "# core", other: "# cores" })} / ${plural(threads, { one: "# thread", other: "# threads" })}${arch ? ` / ${arch}` : ""}`,
			},
		] as {
			value: string | number | undefined
			label?: string
			Icon: React.ElementType
			hide?: boolean
		}[]

		if (memory) {
			const memValue = formatBytes(memory, false, undefined, false)
			info.push({
				value: `${toFixedFloat(memValue.value, memValue.value >= 10 ? 1 : 2)} ${memValue.unit}`,
				Icon: MemoryStickIcon,
				hide: !memory,
				label: t`Memory`,
			})
		}

		return info
	}, [system, details, t])

	let translatedStatus: string = system.status
	if (system.status === SystemStatus.Up) {
		translatedStatus = t({ message: "Up", comment: "Context: System is up" })
	} else if (system.status === SystemStatus.Down) {
		translatedStatus = t({ message: "Down", comment: "Context: System is down" })
	}

	return (
		<div className="border-b border-white/[0.07] pb-3 pt-0.5">
			<div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
				<div className="min-w-0">
					<div className="flex items-center gap-2">
						<button
							type="button"
							onClick={() => navigate(getPagePath($router, "home"))}
							aria-label="Back to Systems"
							className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-white/[0.03] text-muted-foreground touch-manipulation transition-[transform,background-color,color] duration-150 hover:text-foreground active:scale-90 active:bg-white/[0.1]"
						>
							<ChevronLeftIcon className="size-4" />
						</button>
						<Tooltip>
							<TooltipTrigger asChild>
								<span
									className={cn("inline-flex size-2 shrink-0 rounded-full", {
										"bg-[#d8c39e] shadow-[0_0_8px_rgba(216,195,158,0.55)]": system.status === SystemStatus.Up,
										"bg-red-400": system.status === SystemStatus.Down,
										"bg-muted-foreground/40": system.status === SystemStatus.Paused,
										"bg-amber-300": system.status === SystemStatus.Pending,
									})}
								/>
							</TooltipTrigger>
							{!!system.info.ct && (
								<TooltipContent>
									<div className="flex gap-1.5 items-center">
										{system.info.ct === ConnectionType.WebSocket ? (
											<WebSocketIcon className="size-3.5" />
										) : (
											<ChevronRightSquareIcon className="size-3.5" strokeWidth={2} />
										)}
										<span>
											{translatedStatus} · {connectionTypeLabels[system.info.ct as ConnectionType]}
										</span>
									</div>
								</TooltipContent>
							)}
						</Tooltip>
						<h1 className="truncate text-lg font-medium tracking-tight text-foreground">{system.name}</h1>
					</div>

					<div className="mt-1 flex items-center gap-2 overflow-x-auto scrollbar-hide text-[11px] text-muted-foreground/85 text-nowrap tabular-nums">
						{systemInfo.map(({ value, label, Icon, hide }, idx) => {
							if (hide || !value) {
								return null
							}
							const content = (
								<div className="flex items-center gap-1.5">
									<Icon className="size-3.5 opacity-65 shrink-0" />
									<span>{value}</span>
								</div>
							)
							return (
								<div key={String(value)} className="contents">
									{idx > 0 && <span className="text-white/15 select-none">·</span>}
									{label ? (
										<Tooltip delayDuration={120}>
											<TooltipTrigger asChild>{content}</TooltipTrigger>
											<TooltipContent>{label}</TooltipContent>
										</Tooltip>
									) : (
										content
									)}
								</div>
							)
						})}
					</div>
				</div>

				<div className="flex shrink-0 items-center gap-1.5">
					<ChartTimeSelect className="h-8 w-full sm:w-32 text-xs" agentVersion={chartData.agentVersion} />
					<ViewMenu
						grid={grid}
						setGrid={setGrid}
						displayMode={displayMode}
						setDisplayMode={setDisplayMode}
						chartSync={chartSync}
						setChartSync={setChartSync}
					/>
					<ActionsButton system={system} variant="outline" showAlerts />
				</div>
			</div>
		</div>
	)
}
