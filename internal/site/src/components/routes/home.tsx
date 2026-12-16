import { useLingui } from "@lingui/react/macro"
import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import {
	ActivityIcon,
	ArrowUpRightIcon,
	BatteryChargingIcon,
	BatteryIcon,
	CpuIcon,
	HardDriveIcon,
	MemoryStickIcon,
	NetworkIcon,
	ThermometerIcon,
} from "lucide-react"
import { memo, useEffect, useState } from "react"
import { $router, navigate } from "@/components/router"
import { SystemStatus, Unit } from "@/lib/enums"
import { $systems, $systemsLoaded, $userSettings } from "@/lib/stores"
import { cn, formatBytes, secondsToUptimeString } from "@/lib/utils"
import type { SystemRecord } from "@/types"

function formatTemp(celsius: number | undefined, unitTemp: Unit | undefined): string {
	if (celsius === undefined || celsius === null || Number.isNaN(celsius)) return "—"
	return unitTemp === Unit.Fahrenheit ? `${Math.round((celsius * 9) / 5 + 32)}°F` : `${Math.round(celsius)}°C`
}

function getBarColor(pct: number): string {
	if (pct >= 90) return "#d46a5a" // muted terracotta only for critical
	if (pct >= 72) return "#d8c39e" // restrained champagne for elevated
	return "rgba(245, 244, 240, 0.78)" // warm ivory default
}

const PrimaryMetricTile = memo(function PrimaryMetricTile({
	label,
	value,
	icon: Icon,
	subtext,
}: {
	label: string
	value: number
	icon: React.ElementType
	subtext?: string
}) {
	const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
	const display = pct >= 10 || pct === 0 ? `${Math.round(pct)}` : pct.toFixed(1)

	return (
		<div className="flex min-h-0 flex-col justify-between rounded-2xl border border-white/[0.07] bg-[#070709] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-4">
			<div className="flex items-center justify-between gap-2">
				<span className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground/80">{label}</span>
				<Icon className="size-3.5 text-muted-foreground/45" />
			</div>

			<div className="my-2 flex items-baseline gap-1 tabular-nums">
				<span className="text-3xl font-light tracking-[-0.04em] text-[#f5f4f0] sm:text-4xl">{display}</span>
				<span className="text-xs font-normal text-muted-foreground/60">%</span>
			</div>

			<div className="space-y-1.5">
				<div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.08]">
					<div
						className="h-full rounded-full transition-[width,background-color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
						style={{
							width: `${Math.max(2, pct)}%`,
							backgroundColor: getBarColor(pct),
						}}
					/>
				</div>
				{subtext && <div className="truncate text-[10px] text-muted-foreground/55 tabular-nums">{subtext}</div>}
			</div>
		</div>
	)
})

const SecondaryMetricTile = memo(function SecondaryMetricTile({
	label,
	value,
	icon: Icon,
	accent,
}: {
	label: string
	value: string
	icon: React.ElementType
	accent?: string
}) {
	return (
		<div className="flex min-h-0 flex-col justify-between rounded-2xl border border-white/[0.06] bg-[#050507] px-3.5 py-2.5 sm:px-4 sm:py-3">
			<div className="flex items-center justify-between gap-2">
				<span className="text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground/70">{label}</span>
				<Icon className="size-3.5 text-muted-foreground/40" />
			</div>
			<div
				className="mt-1.5 truncate text-sm font-normal tracking-tight text-[#f5f4f0]/90 tabular-nums sm:text-base"
				style={accent ? { color: accent } : undefined}
			>
				{value}
			</div>
		</div>
	)
})

function formatNetThroughput(system: SystemRecord, unitNet: Unit | undefined): string {
	const raw = system.info?.bb ?? system.info?.b
	if (raw === undefined || raw === null) return "—"
	const isBytes = unitNet !== Unit.Bits
	const bytesPerSec = system.info?.bb !== undefined ? raw : raw * 1024 * 1024
	const formatted = formatBytes(bytesPerSec, true, unitNet, false)
	const val = formatted.value >= 100 ? Math.round(formatted.value) : Number(formatted.value.toFixed(1))
	return `${val} ${formatted.unit}${isBytes ? "" : ""}`
}

export default memo(function Home() {
	const { t } = useLingui()
	const systems = useStore($systems)
	const systemsLoaded = useStore($systemsLoaded)
	const userSettings = useStore($userSettings)
	const [selectedId, setSelectedId] = useState<string | null>(null)

	useEffect(() => {
		document.title = `${t`Overview`} / Second Phone`
	}, [t])

	const activeSystem = systems.find((s) => s.id === selectedId) ?? systems[0] ?? null

	if (!systemsLoaded && !activeSystem) {
		return <div className="h-full w-full" />
	}

	if (!activeSystem) {
		return (
			<div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
				<p className="text-sm font-medium tracking-tight text-[#f5f4f0]/80">No hosts connected</p>
				<p className="text-xs text-muted-foreground/65">Start the local agent to stream live telemetry.</p>
			</div>
		)
	}

	const isUp = activeSystem.status === SystemStatus.Up
	const isDown = activeSystem.status === SystemStatus.Down
	const info = activeSystem.info ?? {}

	const cpu = info.cpu ?? 0
	const ram = info.mp ?? 0
	const hasGpu = info.g !== undefined
	const gpuOrLoad = hasGpu ? (info.g ?? 0) : Math.min(100, Math.round((info.la?.[0] ?? 0) * 10))
	const disk = info.dp ?? 0

	const loadAvg = info.la?.length ? info.la.map((n) => n.toFixed(2)).join(" · ") : "—"
	const netStr = formatNetThroughput(activeSystem, userSettings.unitNet)
	const tempVal = info.dt
	const tempStr = formatTemp(tempVal, userSettings.unitTemp)
	const tempAccent =
		tempVal !== undefined && tempVal >= 88 ? "#d46a5a" : tempVal !== undefined && tempVal >= 75 ? "#d8c39e" : undefined

	const hasBattery = info.bat !== undefined && info.bat[0] !== undefined
	const batteryPct = hasBattery ? `${Math.round(info.bat![0])}%` : null
	const batteryCharging = hasBattery && info.bat![1] === 1
	const uptimeStr = info.u ? secondsToUptimeString(info.u) : "—"

	return (
		<div className="flex h-full min-h-0 w-full flex-col justify-between gap-3 py-1">
			{/* Top hairline status bar */}
			<header className="flex shrink-0 items-center justify-between gap-3 border-b border-white/[0.07] pb-2.5">
				<div className="flex min-w-0 items-center gap-2.5">
					<span
						className={cn(
							"inline-flex size-2 shrink-0 rounded-full",
							isUp && "bg-[#d8c39e] shadow-[0_0_8px_rgba(216,195,158,0.55)]",
							isDown && "bg-[#d46a5a]",
							!isUp && !isDown && "bg-muted-foreground/40"
						)}
					/>
					<h1 className="truncate text-base font-medium tracking-tight text-[#f5f4f0]">{activeSystem.name}</h1>
					<span className="hidden text-[11px] uppercase tracking-[0.14em] text-muted-foreground/55 sm:inline tabular-nums">
						· {isUp ? `UP ${uptimeStr}` : activeSystem.status}
					</span>
				</div>

				<div className="flex shrink-0 items-center gap-2">
					{systems.length > 1 && (
						<div className="flex items-center gap-1 rounded-full border border-white/[0.07] bg-[#08080b] p-0.5">
							{systems.slice(0, 4).map((sys) => (
								<button
									key={sys.id}
									type="button"
									onClick={() => setSelectedId(sys.id)}
									className={cn(
										"rounded-full px-2.5 py-0.5 text-[11px] font-medium touch-manipulation transition-colors",
										sys.id === activeSystem.id
											? "bg-white/[0.1] text-[#f5f4f0]"
											: "text-muted-foreground/70 hover:text-foreground"
									)}
								>
									{sys.name}
								</button>
							))}
						</div>
					)}
					<button
						type="button"
						onClick={() => navigate(getPagePath($router, "system", { id: activeSystem.id }))}
						className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1 text-[11px] font-medium tracking-[0.06em] text-[#f5f4f0]/85 touch-manipulation transition-[transform,background-color] duration-150 active:scale-95 active:bg-white/[0.1]"
					>
						<span>Charts</span>
						<ArrowUpRightIcon className="size-3 opacity-70" />
					</button>
				</div>
			</header>

			{/* Primary 4-tile telemetry instrument grid (tapping opens full System Detail charts) */}
			<button
				type="button"
				onClick={() => navigate(getPagePath($router, "system", { id: activeSystem.id }))}
				className="grid min-h-0 flex-1 grid-cols-2 gap-2.5 text-left touch-manipulation landscape:grid-cols-4 sm:gap-3"
			>
				<PrimaryMetricTile label="CPU" value={cpu} icon={CpuIcon} subtext={info.c ? `${info.c} cores` : undefined} />
				<PrimaryMetricTile label="Memory" value={ram} icon={MemoryStickIcon} />
				<PrimaryMetricTile label={hasGpu ? "GPU" : "Load"} value={gpuOrLoad} icon={ActivityIcon} />
				<PrimaryMetricTile label="Disk" value={disk} icon={HardDriveIcon} />
			</button>

			{/* Secondary 4-tile precision telemetry strip */}
			<div className="grid shrink-0 grid-cols-2 gap-2.5 landscape:grid-cols-4 sm:gap-3">
				<SecondaryMetricTile label="Load Avg" value={loadAvg} icon={ActivityIcon} />
				<SecondaryMetricTile label="Network" value={netStr} icon={NetworkIcon} />
				<SecondaryMetricTile label="Thermal" value={tempStr} icon={ThermometerIcon} accent={tempAccent} />
				<SecondaryMetricTile
					label={batteryPct ? (batteryCharging ? "Power · AC" : "Battery") : "Uptime"}
					value={batteryPct ?? uptimeStr}
					icon={batteryCharging ? BatteryChargingIcon : BatteryIcon}
				/>
			</div>
		</div>
	)
})
