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
import { memo, useEffect, useId, useRef, useState } from "react"
import { $router, navigate } from "@/components/router"
import { pb } from "@/lib/api"
import { SystemStatus, Unit } from "@/lib/enums"
import { $liveWindow, $systems, $systemsLoaded, $userSettings, LIVE_WINDOWS } from "@/lib/stores"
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

const MAX_SPARK_POINTS = 300

const MiniSparkline = memo(function MiniSparkline({ samples, color }: { samples: number[]; color: string }) {
	const gradId = useId()
	const pts = samples.length >= 2 ? samples : [samples[0] ?? 0, samples[0] ?? 0]
	const w = 72
	const h = 28
	const padX = 3
	const padY = 3
	const rawMin = Math.min(...pts)
	const rawMax = Math.max(...pts)
	// Auto-range Y domain with at least an 8% span so real fluctuations stay legible instead of flat
	const span = Math.max(8, rawMax - rawMin)
	const minVal = Math.max(0, rawMin - span * 0.2)
	const maxVal = Math.min(100, Math.max(minVal + 8, rawMax + span * 0.2))
	const innerW = w - padX * 2
	const innerH = h - padY * 2
	const stepX = innerW / (pts.length - 1)

	const coords = pts.map((v, i) => {
		const x = padX + i * stepX
		const clamped = Math.max(minVal, Math.min(maxVal, v))
		const y = padY + innerH - ((clamped - minVal) / (maxVal - minVal)) * innerH
		return [x, y] as const
	})

	const linePath = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")
	const areaPath = `${linePath} L${(w - padX).toFixed(1)},${h} L${padX},${h} Z`
	const [lastX, lastY] = coords[coords.length - 1]

	return (
		<svg viewBox={`0 0 ${w} ${h}`} className="h-7 min-w-0 flex-1 max-w-[4.75rem] sm:h-8" aria-hidden="true">
			<defs>
				<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor={color} stopOpacity="0.22" />
					<stop offset="100%" stopColor={color} stopOpacity="0" />
				</linearGradient>
			</defs>
			<path d={areaPath} fill={`url(#${gradId})`} />
			<path
				d={linePath}
				fill="none"
				stroke={color}
				strokeWidth="1.4"
				strokeLinecap="round"
				strokeLinejoin="round"
				vectorEffect="non-scaling-stroke"
			/>
			<circle cx={lastX} cy={lastY} r="2" fill={color} />
		</svg>
	)
})

const PrimaryMetricTile = memo(function PrimaryMetricTile({
	label,
	value,
	samples,
	icon: Icon,
	subtext,
}: {
	label: string
	value: number
	samples: number[]
	icon: React.ElementType
	subtext?: string
}) {
	const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
	const display = pct >= 10 || pct === 0 ? `${Math.round(pct)}` : pct.toFixed(1)
	const barColor = getBarColor(pct)

	return (
		<div className="flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.07] bg-[#070709] p-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] sm:p-4">
			<div className="flex items-center justify-between gap-2">
				<span className="truncate text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground/80">
					{label}
				</span>
				<Icon className="size-3.5 shrink-0 text-muted-foreground/45" />
			</div>

			<div className="my-2 flex min-w-0 items-end justify-between gap-2">
				<div className="flex shrink-0 items-baseline gap-0.5 tabular-nums">
					<span className="text-2xl font-light tracking-[-0.04em] text-[#f5f4f0] sm:text-3xl">{display}</span>
					<span className="text-[11px] font-normal text-muted-foreground/60">%</span>
				</div>
				<MiniSparkline samples={samples} color={barColor} />
			</div>

			<div className="space-y-1.5">
				<div className="h-[2px] w-full overflow-hidden rounded-full bg-white/[0.08]">
					<div
						className="h-full rounded-full transition-[width,background-color] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
						style={{
							width: `${Math.max(2, pct)}%`,
							backgroundColor: barColor,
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

export default memo(function Home({ active = true }: { active?: boolean }) {
	const { t } = useLingui()
	const systemsStore = useStore($systems)
	const [systems, setSystems] = useState<SystemRecord[]>(() => systemsStore)
	const lastOffscreenRef = useRef(0)
	const systemsLoaded = useStore($systemsLoaded)
	const userSettings = useStore($userSettings)
	const liveWindow = useStore($liveWindow)
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const windowPoints = LIVE_WINDOWS.find((w) => w.id === liveWindow)?.seconds ?? 20

	// Update immediately while active; throttle off-screen neighbor slide to 10s to save mobile CPU/battery
	useEffect(() => {
		const now = performance.now()
		if (!active && lastOffscreenRef.current > 0 && now - lastOffscreenRef.current < 10_000) {
			return
		}
		lastOffscreenRef.current = now
		setSystems(systemsStore)
	}, [systemsStore, active])

	useEffect(() => {
		if (active) {
			document.title = `${t`Overview`} / Second Phone`
		}
	}, [active, t])

	const activeSystem = systems.find((s) => s.id === selectedId) ?? systems[0] ?? null
	const historyRef = useRef<Record<string, { cpu: number[]; ram: number[]; gpu: number[]; disk: number[] }>>({})
	const seededRef = useRef<Set<string>>(new Set())
	const [, setHistoryTick] = useState(0)

	// Seed sparklines once from recent system_stats so curves are populated immediately on load
	const sysId = activeSystem?.id
	useEffect(() => {
		if (!sysId || seededRef.current.has(sysId)) return
		seededRef.current.add(sysId)
		pb.collection("system_stats")
			.getList(1, 30, {
				filter: pb.filter("system={:id} && type='1m'", { id: sysId }),
				sort: "-created",
				fields: "stats",
			})
			.then((res) => {
				if (!res.items.length) return
				const ordered = [...res.items].reverse()
				const cpuPts: number[] = []
				const ramPts: number[] = []
				const gpuPts: number[] = []
				const diskPts: number[] = []
				for (const item of ordered) {
					const st = item.stats ?? {}
					cpuPts.push(st.cpu ?? 0)
					ramPts.push(st.mp ?? 0)
					const gpus = st.g ? Object.values(st.g as Record<string, { u?: number }>) : []
					const maxGpu = gpus.length
						? Math.max(...gpus.map((g) => g?.u ?? 0))
						: Math.min(100, Math.round((st.la?.[0] ?? 0) * 10))
					gpuPts.push(maxGpu)
					diskPts.push(st.dp ?? 0)
				}
				historyRef.current[sysId] = { cpu: cpuPts, ram: ramPts, gpu: gpuPts, disk: diskPts }
				setHistoryTick((n) => n + 1)
			})
			.catch(() => {})
	}, [sysId])

	// Append live realtime telemetry samples as they arrive
	const sysInfo = activeSystem?.info
	if (sysId && sysInfo) {
		let hist = historyRef.current[sysId]
		if (!hist) {
			hist = { cpu: [], ram: [], gpu: [], disk: [] }
			historyRef.current[sysId] = hist
		}
		const cpuVal = sysInfo.cpu ?? 0
		const ramVal = sysInfo.mp ?? 0
		const gpuVal = sysInfo.g !== undefined ? sysInfo.g : Math.min(100, Math.round((sysInfo.la?.[0] ?? 0) * 10))
		const diskVal = sysInfo.dp ?? 0
		const lastIdx = hist.cpu.length - 1
		if (
			lastIdx < 0 ||
			hist.cpu[lastIdx] !== cpuVal ||
			hist.ram[lastIdx] !== ramVal ||
			hist.gpu[lastIdx] !== gpuVal ||
			hist.disk[lastIdx] !== diskVal
		) {
			hist.cpu.push(cpuVal)
			hist.ram.push(ramVal)
			hist.gpu.push(gpuVal)
			hist.disk.push(diskVal)
			if (hist.cpu.length > MAX_SPARK_POINTS) {
				hist.cpu.shift()
				hist.ram.shift()
				hist.gpu.shift()
				hist.disk.shift()
			}
		}
	}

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

	const batLevel = info.bat?.[0]
	const batteryPct = batLevel !== undefined ? `${Math.round(batLevel)}%` : null
	const batteryCharging = batLevel !== undefined && info.bat?.[1] === 1
	const uptimeStr = info.u ? secondsToUptimeString(info.u) : "—"
	const rawHist = historyRef.current[activeSystem.id] ?? { cpu: [cpu], ram: [ram], gpu: [gpuOrLoad], disk: [disk] }
	const hist = {
		cpu: rawHist.cpu.slice(-windowPoints),
		ram: rawHist.ram.slice(-windowPoints),
		gpu: rawHist.gpu.slice(-windowPoints),
		disk: rawHist.disk.slice(-windowPoints),
	}

	return (
		<div className="flex h-full min-h-0 w-full flex-col justify-between gap-3 py-1">
			{/* Top hairline status bar */}
			<header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] pb-2.5">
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
										"whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium touch-manipulation transition-colors",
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
						onClick={() => navigate(getPagePath($router, "telemetry", { section: "core" }))}
						className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.1] bg-white/[0.03] px-3 py-1 text-[11px] font-medium tracking-[0.06em] text-[#f5f4f0]/85 touch-manipulation transition-[transform,background-color] duration-150 active:scale-95 active:bg-white/[0.1]"
					>
						<span>Telemetry</span>
						<ArrowUpRightIcon className="size-3 opacity-70" />
					</button>
				</div>
			</header>

			{/* Primary 4-tile telemetry instrument grid (tapping opens full System Telemetry charts) */}
			<button
				type="button"
				onClick={() => navigate(getPagePath($router, "telemetry", { section: "core" }))}
				className="grid min-h-0 flex-1 grid-cols-2 gap-2.5 text-left touch-manipulation landscape:grid-cols-4 sm:gap-3"
			>
				<PrimaryMetricTile
					label="CPU"
					value={cpu}
					samples={hist.cpu}
					icon={CpuIcon}
					subtext={info.c ? `${info.c} cores` : undefined}
				/>
				<PrimaryMetricTile label="Memory" value={ram} samples={hist.ram} icon={MemoryStickIcon} />
				<PrimaryMetricTile label={hasGpu ? "GPU" : "Load"} value={gpuOrLoad} samples={hist.gpu} icon={ActivityIcon} />
				<PrimaryMetricTile label="Disk" value={disk} samples={hist.disk} icon={HardDriveIcon} />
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
