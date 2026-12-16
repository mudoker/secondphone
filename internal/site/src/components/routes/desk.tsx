import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import {
	AlertTriangleIcon,
	ArrowUpRightIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ClockIcon,
	CpuIcon,
	ExpandIcon,
	HardDriveIcon,
	LayoutDashboardIcon,
	Maximize2Icon,
	MemoryStickIcon,
	Minimize2Icon,
	PlusIcon,
	ThermometerIcon,
	Trash2Icon,
	WifiOffIcon,
	ZapIcon,
} from "lucide-react"
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { $router, navigate } from "@/components/router"
import { Unit } from "@/lib/enums"
import { $alerts, $systems, $userSettings } from "@/lib/stores"
import { cn } from "@/lib/utils"
import type { SystemRecord } from "@/types"

interface PlainDate {
	year: number
	month: number // 1-12
	day: number // 1-31
}

interface DeskNote {
	text: string
	done: boolean
}

type DeskPalette = "cyan" | "violet" | "amber" | "crimson"

interface DeskPrefs {
	hour24: boolean
	showSeconds: boolean
	palette: DeskPalette
	aodEnabled: boolean
	mondayFirst: boolean
}

const PALETTES: ReadonlyArray<{ id: DeskPalette; label: string; dot: string; accent: string; accent2: string }> = [
	{ id: "cyan", label: "Obsidian Cyan", dot: "#38bdf8", accent: "#38bdf8", accent2: "#34d399" },
	{ id: "violet", label: "Aurora Violet", dot: "#a78bfa", accent: "#a78bfa", accent2: "#e879f9" },
	{ id: "amber", label: "Solar Amber", dot: "#fbbf24", accent: "#fbbf24", accent2: "#fb7185" },
	{ id: "crimson", label: "Night Crimson", dot: "#ef4444", accent: "#ef4444", accent2: "#f87171" },
]

const PREFS_KEY = "second-phone-desk-prefs-v2"
const NOTES_KEY = "second-phone-desk-notes-v2"
const SPARKLINE_MAX = 20

const DEFAULT_PREFS: DeskPrefs = {
	hour24: true,
	showSeconds: false,
	palette: "cyan",
	aodEnabled: true,
	mondayFirst: true,
}

function loadPrefs(): DeskPrefs {
	try {
		const raw = localStorage.getItem(PREFS_KEY)
		return raw ? { ...DEFAULT_PREFS, ...JSON.parse(raw) } : DEFAULT_PREFS
	} catch {
		return DEFAULT_PREFS
	}
}

function savePrefs(prefs: DeskPrefs) {
	try {
		localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
	} catch {
		// ignore quota
	}
}

function loadNotes(): Record<string, DeskNote[]> {
	try {
		const raw = localStorage.getItem(NOTES_KEY)
		return raw ? JSON.parse(raw) : {}
	} catch {
		return {}
	}
}

function saveNotes(notes: Record<string, DeskNote[]>) {
	try {
		localStorage.setItem(NOTES_KEY, JSON.stringify(notes))
	} catch {
		// ignore quota
	}
}

function toDateKey(d: PlainDate): string {
	return `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`
}

function getTodayPlain(): PlainDate {
	const now = new Date()
	return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }
}

function getDaysInMonth(year: number, month: number): number {
	return new Date(year, month, 0).getDate()
}

function getFirstWeekdayOfMonth(year: number, month: number): number {
	return new Date(year, month - 1, 1).getDay()
}

function getIsoWeekNumber(d: PlainDate): number {
	const date = new Date(Date.UTC(d.year, d.month - 1, d.day))
	const dayNum = date.getUTCDay() || 7
	date.setUTCDate(date.getUTCDate() + 4 - dayNum)
	const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
	return Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7)
}

function getGreeting(hours: number): string {
	if (hours < 5) return "Late Night"
	if (hours < 12) return "Good Morning"
	if (hours < 17) return "Good Afternoon"
	if (hours < 22) return "Good Evening"
	return "Night Mode"
}

function formatUptime(seconds: number): string {
	if (!seconds || seconds < 0) return "—"
	const days = Math.floor(seconds / 86400)
	const hours = Math.floor((seconds % 86400) / 3600)
	const mins = Math.floor((seconds % 3600) / 60)
	if (days > 0) return `${days}d ${hours}h`
	if (hours > 0) return `${hours}h ${mins}m`
	return `${mins}m`
}

function formatTemp(celsius: number | undefined, unitTemp: Unit | undefined): string | null {
	if (celsius === undefined || celsius === null || Number.isNaN(celsius)) return null
	return unitTemp === Unit.Fahrenheit ? `${Math.round((celsius * 9) / 5 + 32)}°F` : `${Math.round(celsius)}°C`
}

function useSmartClock(showSeconds: boolean): Date {
	const [now, setNow] = useState(() => new Date())

	useEffect(() => {
		let timerId: number | undefined
		const schedule = () => {
			const current = new Date()
			setNow(current)
			const delay = showSeconds
				? 1000 - current.getMilliseconds() + 15
				: 60_000 - (current.getSeconds() * 1000 + current.getMilliseconds()) + 25
			timerId = window.setTimeout(schedule, delay)
		}
		const handleVisibility = () => {
			if (document.visibilityState === "visible") {
				window.clearTimeout(timerId)
				schedule()
			} else {
				window.clearTimeout(timerId)
			}
		}
		schedule()
		document.addEventListener("visibilitychange", handleVisibility)
		return () => {
			window.clearTimeout(timerId)
			document.removeEventListener("visibilitychange", handleVisibility)
		}
	}, [showSeconds])

	return now
}

type WakeLockStatus = "active" | "inactive" | "unsupported"

function useWakeLock(enabled: boolean): { status: WakeLockStatus } {
	const supported = typeof navigator !== "undefined" && "wakeLock" in navigator
	const [status, setStatus] = useState<WakeLockStatus>(supported ? "inactive" : "unsupported")
	const sentinelRef = useRef<WakeLockSentinel | null>(null)

	const acquire = useCallback(async () => {
		if (!supported || !enabled || document.visibilityState !== "visible") return
		try {
			if (sentinelRef.current && !sentinelRef.current.released) {
				setStatus("active")
				return
			}
			const sentinel = await navigator.wakeLock.request("screen")
			sentinelRef.current = sentinel
			setStatus("active")
			sentinel.addEventListener("release", () => {
				if (sentinelRef.current === sentinel) sentinelRef.current = null
				setStatus("inactive")
			})
		} catch {
			setStatus("inactive")
		}
	}, [enabled, supported])

	useEffect(() => {
		if (!supported) {
			setStatus("unsupported")
			return
		}
		if (!enabled) {
			sentinelRef.current?.release().catch(() => {})
			sentinelRef.current = null
			setStatus("inactive")
			return
		}
		acquire()
		const onVisibility = () => {
			if (document.visibilityState === "visible") acquire()
		}
		const onPointerDown = () => {
			if (!sentinelRef.current || sentinelRef.current.released) acquire()
		}
		document.addEventListener("visibilitychange", onVisibility)
		document.addEventListener("pointerdown", onPointerDown, { passive: true })
		return () => {
			document.removeEventListener("visibilitychange", onVisibility)
			document.removeEventListener("pointerdown", onPointerDown)
			sentinelRef.current?.release().catch(() => {})
			sentinelRef.current = null
		}
	}, [acquire, enabled, supported])

	return { status }
}

const PIXEL_OFFSETS: ReadonlyArray<readonly [number, number]> = [
	[0, 0],
	[2, 0],
	[2, 2],
	[0, 2],
	[-2, 2],
	[-2, 0],
	[-2, -2],
	[0, -2],
	[2, -2],
]

function useOledPixelShift(enabled: boolean): readonly [number, number] {
	const [idx, setIdx] = useState(0)
	useEffect(() => {
		const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
		if (!enabled || reduced) {
			setIdx(0)
			return
		}
		const id = window.setInterval(() => {
			if (document.visibilityState === "visible") {
				setIdx((prev) => (prev + 1) % PIXEL_OFFSETS.length)
			}
		}, 180_000)
		return () => window.clearInterval(id)
	}, [enabled])
	return PIXEL_OFFSETS[idx]
}

function rubberband(overshoot: number, dimension: number, constant = 0.35): number {
	return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

function metricColor(value: number, nightMode: boolean, accent: string): { bar: string; stroke: string } {
	if (nightMode) {
		return value >= 85 ? { bar: "bg-red-500", stroke: "#ef4444" } : { bar: "bg-red-600/85", stroke: "#dc2626" }
	}
	if (value >= 85) return { bar: "bg-rose-500", stroke: "#f43f5e" }
	if (value >= 65) return { bar: "bg-amber-400", stroke: "#fbbf24" }
	return { bar: "bg-emerald-400", stroke: accent }
}

const RollingText = memo(({ value, className }: { value: string; className?: string }) => (
	<span className={cn("inline-flex items-baseline", className)}>
		{value.split("").map((ch, pos) => (
			<span key={`${pos}-${ch}`} className={ch === ":" ? "mx-[0.02em] opacity-50" : "desk-digit-tick"}>
				{ch}
			</span>
		))}
	</span>
))

const MiniSparkline = memo(({ points, stroke }: { points: number[]; stroke: string }) => {
	const gradId = useId()
	if (points.length < 2) return null
	const w = 64
	const h = 18
	const pad = 2
	const coords = points.map((v, i) => {
		const x = (i / (points.length - 1)) * w
		const clamped = Math.max(0, Math.min(100, v))
		const y = h - pad - (clamped / 100) * (h - pad * 2)
		return [x, y] as const
	})
	const linePath = coords.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join(" ")
	const areaPath = `${linePath} L${w},${h} L0,${h} Z`
	const [lastX, lastY] = coords[coords.length - 1]

	return (
		<svg viewBox={`0 0 ${w} ${h}`} className="h-4 w-14 shrink-0 overflow-visible" aria-hidden="true">
			<defs>
				<linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
					<stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
					<stop offset="100%" stopColor={stroke} stopOpacity="0" />
				</linearGradient>
			</defs>
			<path d={areaPath} fill={`url(#${gradId})`} />
			<path d={linePath} fill="none" stroke={stroke} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
			<circle cx={lastX} cy={lastY} r="2" fill={stroke} />
		</svg>
	)
})

interface MetricPillProps {
	label: string
	value: number
	icon: React.ReactNode
	nightMode: boolean
	accentHex: string
	history?: number[]
}

const MetricCell = memo(({ label, value, icon, nightMode, accentHex, history }: MetricPillProps) => {
	const clamped = Math.max(0, Math.min(100, Math.round(value)))
	const c = metricColor(clamped, nightMode, accentHex)
	return (
		<div
			className={cn(
				"desk-subcard flex flex-col justify-between rounded-xl border px-2.5 py-2",
				nightMode ? "border-red-950/75 bg-red-950/15" : "border-white/[0.08] bg-white/[0.03]"
			)}
		>
			<div className="flex items-center justify-between gap-1">
				<span className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-[0.14em] opacity-55">
					{icon}
					{label}
				</span>
				{history && history.length >= 2 && <MiniSparkline points={history} stroke={c.stroke} />}
			</div>
			<div className="mt-1 flex items-center gap-2">
				<span className="text-sm font-semibold leading-none tabular-nums sm:text-base">{clamped}%</span>
				<div className={cn("h-1 flex-1 overflow-hidden rounded-full", nightMode ? "bg-red-950/60" : "bg-white/[0.08]")}>
					<div
						className={cn("desk-bar-fill h-full w-full rounded-full", c.bar)}
						style={{ transform: `scaleX(${clamped / 100})` }}
					/>
				</div>
			</div>
		</div>
	)
})

export default memo(function DeskView() {
	const systems = useStore($systems)
	const alerts = useStore($alerts)
	const { unitTemp } = useStore($userSettings, { keys: ["unitTemp"] })

	const [prefs, setPrefs] = useState<DeskPrefs>(loadPrefs)
	const [isFullscreen, setIsFullscreen] = useState(false)
	const [isOffline, setIsOffline] = useState(typeof navigator !== "undefined" ? !navigator.onLine : false)

	const today = getTodayPlain()
	const [viewYear, setViewYear] = useState(today.year)
	const [viewMonth, setViewMonth] = useState(today.month)
	const [monthDir, setMonthDir] = useState<"next" | "prev" | null>(null)
	const [selectedDate, setSelectedDate] = useState<PlainDate>(today)
	const [notes, setNotes] = useState<Record<string, DeskNote[]>>(loadNotes)
	const [noteDraft, setNoteDraft] = useState("")
	const [showNoteModal, setShowNoteModal] = useState(false)
	const [calDragX, setCalDragX] = useState(0)
	const swipeRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startTime: number
		locked: "x" | "y" | null
	} | null>(null)

	const [historyMap, setHistoryMap] = useState<Record<string, { cpu: number[]; ram: number[] }>>({})

	useEffect(() => {
		const onFsChange = () => setIsFullscreen(!!document.fullscreenElement)
		const onOnline = () => setIsOffline(false)
		const onOffline = () => setIsOffline(true)
		document.addEventListener("fullscreenchange", onFsChange)
		window.addEventListener("online", onOnline)
		window.addEventListener("offline", onOffline)
		return () => {
			document.removeEventListener("fullscreenchange", onFsChange)
			window.removeEventListener("online", onOnline)
			window.removeEventListener("offline", onOffline)
		}
	}, [])

	const toggleFullscreen = useCallback(() => {
		if (!document.fullscreenEnabled) return
		if (document.fullscreenElement) {
			document.exitFullscreen().catch(() => {})
		} else {
			document.documentElement.requestFullscreen().catch(() => {})
		}
	}, [])

	const night = prefs.palette === "crimson"
	const activePalette = useMemo(() => PALETTES.find((p) => p.id === prefs.palette) ?? PALETTES[0], [prefs.palette])
	const effectiveShowSeconds = prefs.showSeconds && !night
	const now = useSmartClock(effectiveShowSeconds)
	const { status: wakeStatus } = useWakeLock(prefs.aodEnabled)
	const [shiftX, shiftY] = useOledPixelShift(prefs.aodEnabled)

	const updatePref = useCallback(<K extends keyof DeskPrefs>(key: K, value: DeskPrefs[K]) => {
		setPrefs((prev) => {
			const next = { ...prev, [key]: value }
			savePrefs(next)
			return next
		})
	}, [])

	const activeSystem: SystemRecord | undefined = useMemo(() => {
		if (!systems.length) return undefined
		return systems.find((s) => s.status === "up") ?? systems[0]
	}, [systems])

	useEffect(() => {
		if (!activeSystem?.info || !activeSystem.updated) return
		const { id, info } = activeSystem
		if (typeof info.cpu !== "number" || typeof info.mp !== "number") return
		setHistoryMap((prev) => {
			const cur = prev[id] ?? { cpu: [], ram: [] }
			return {
				...prev,
				[id]: {
					cpu: [...cur.cpu, info.cpu].slice(-SPARKLINE_MAX),
					ram: [...cur.ram, info.mp].slice(-SPARKLINE_MAX),
				},
			}
		})
	}, [activeSystem?.id, activeSystem?.updated, activeSystem?.info?.cpu, activeSystem?.info?.mp])

	const activeHistory = activeSystem ? historyMap[activeSystem.id] : undefined

	const liveTodayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`
	const liveToday: PlainDate = useMemo(
		() => ({ year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() }),
		[liveTodayKey]
	)

	const timeDisplay = useMemo(() => {
		const rawHours = now.getHours()
		const mins = String(now.getMinutes()).padStart(2, "0")
		const secs = String(now.getSeconds()).padStart(2, "0")
		const dayProgress = Math.round(((rawHours * 60 + now.getMinutes()) / 1440) * 100)
		const greeting = getGreeting(rawHours)

		if (prefs.hour24) {
			return { main: `${String(rawHours).padStart(2, "0")}:${mins}`, secs, period: "", dayProgress, greeting }
		}
		const period = rawHours >= 12 ? "PM" : "AM"
		const h12 = rawHours % 12 || 12
		return { main: `${h12}:${mins}`, secs, period, dayProgress, greeting }
	}, [now, prefs.hour24])

	const dateHeading = useMemo(
		() => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(now),
		[liveTodayKey]
	)
	const isoWeek = useMemo(() => getIsoWeekNumber(liveToday), [liveToday])
	const monthLabel = useMemo(
		() =>
			new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(
				new Date(viewYear, viewMonth - 1, 1)
			),
		[viewYear, viewMonth]
	)

	const weekdayHeaders = useMemo(() => {
		const base = ["S", "M", "T", "W", "T", "F", "S"]
		return prefs.mondayFirst ? [...base.slice(1), base[0]] : base
	}, [prefs.mondayFirst])

	const calendarCells = useMemo(() => {
		const firstDow = getFirstWeekdayOfMonth(viewYear, viewMonth)
		const leading = prefs.mondayFirst ? (firstDow + 6) % 7 : firstDow
		const daysInCurrent = getDaysInMonth(viewYear, viewMonth)
		const prevMonth = viewMonth === 1 ? 12 : viewMonth - 1
		const prevYear = viewMonth === 1 ? viewYear - 1 : viewYear
		const daysInPrev = getDaysInMonth(prevYear, prevMonth)
		const nextMonth = viewMonth === 12 ? 1 : viewMonth + 1
		const nextYear = viewMonth === 12 ? viewYear + 1 : viewYear

		const cells: Array<{ date: PlainDate; inMonth: boolean }> = []
		for (let i = leading - 1; i >= 0; i--) {
			cells.push({ date: { year: prevYear, month: prevMonth, day: daysInPrev - i }, inMonth: false })
		}
		for (let d = 1; d <= daysInCurrent; d++) {
			cells.push({ date: { year: viewYear, month: viewMonth, day: d }, inMonth: true })
		}
		let nextDay = 1
		while (cells.length < 42) {
			cells.push({ date: { year: nextYear, month: nextMonth, day: nextDay++ }, inMonth: false })
		}
		return cells
	}, [viewYear, viewMonth, prefs.mondayFirst])

	const stepMonth = (delta: number) => {
		setMonthDir(delta > 0 ? "next" : "prev")
		let m = viewMonth + delta
		let y = viewYear
		if (m < 1) {
			m = 12
			y -= 1
		} else if (m > 12) {
			m = 1
			y += 1
		}
		setViewYear(y)
		setViewMonth(m)
	}

	const jumpToday = () => {
		setMonthDir(null)
		setViewYear(liveToday.year)
		setViewMonth(liveToday.month)
		setSelectedDate(liveToday)
	}

	const onCalendarPointerDown = (e: React.PointerEvent<HTMLElement>) => {
		if (swipeRef.current || e.button !== 0) return
		if ((e.target as HTMLElement).closest("input, textarea")) return
		swipeRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startTime: performance.now(),
			locked: null,
		}
	}

	const onCalendarPointerMove = (e: React.PointerEvent<HTMLElement>) => {
		const s = swipeRef.current
		if (!s || s.pointerId !== e.pointerId) return
		const dx = e.clientX - s.startX
		const dy = e.clientY - s.startY
		if (!s.locked) {
			if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return
			s.locked = Math.abs(dx) > Math.abs(dy) ? "x" : "y"
			if (s.locked === "x") e.currentTarget.setPointerCapture(e.pointerId)
		}
		if (s.locked === "x") setCalDragX(rubberband(dx, 160, 0.32))
	}

	const onCalendarPointerUp = (e: React.PointerEvent<HTMLElement>) => {
		const s = swipeRef.current
		if (!s || s.pointerId !== e.pointerId) return
		swipeRef.current = null
		if (s.locked === "x") {
			const dx = e.clientX - s.startX
			const elapsed = Math.max(1, performance.now() - s.startTime)
			if (Math.abs(dx) >= 44 || Math.abs(dx) / elapsed > 0.25) {
				stepMonth(dx < 0 ? 1 : -1)
			}
		}
		setCalDragX(0)
	}

	const selectedKey = toDateKey(selectedDate)
	const selectedNotes = notes[selectedKey] ?? []

	const addNote = (e: React.FormEvent) => {
		e.preventDefault()
		const text = noteDraft.trim()
		if (!text) return
		setNotes((prev) => {
			const next = { ...prev, [selectedKey]: [...(prev[selectedKey] ?? []), { text, done: false }] }
			saveNotes(next)
			return next
		})
		setNoteDraft("")
	}

	const toggleNote = (index: number) => {
		setNotes((prev) => {
			const list = (prev[selectedKey] ?? []).map((n, i) => (i === index ? { ...n, done: !n.done } : n))
			const next = { ...prev, [selectedKey]: list }
			saveNotes(next)
			return next
		})
	}

	const removeNote = (index: number) => {
		setNotes((prev) => {
			const list = (prev[selectedKey] ?? []).filter((_, i) => i !== index)
			const next = { ...prev }
			if (list.length === 0) delete next[selectedKey]
			else next[selectedKey] = list
			saveNotes(next)
			return next
		})
	}

	const triggeredAlertCount = useMemo(() => {
		let count = 0
		for (const sysAlerts of Object.values(alerts)) {
			for (const alert of sysAlerts.values()) {
				if (alert.triggered) count++
			}
		}
		return count
	}, [alerts])

	const tempStr = activeSystem ? formatTemp(activeSystem.info?.dt, unitTemp) : null

	return (
		<div
			className="desk-surface relative flex flex-col justify-between overflow-x-hidden overflow-y-auto landscape:overflow-hidden"
			data-palette={prefs.palette}
			data-night={night ? "true" : "false"}
		>
			<div
				className={cn(
					"flex h-full min-h-0 w-full flex-1 flex-col justify-between gap-2 p-2.5 sm:gap-3 sm:p-4",
					night && "opacity-75"
				)}
				style={{
					transform: `translate3d(${shiftX}px, ${shiftY}px, 0)`,
					transition: "transform 1.2s ease-in-out, opacity 350ms ease",
				}}
			>
				{/* Ultra-slim futuristic header */}
				<header className="desk-stagger-1 flex h-7 shrink-0 items-center justify-between gap-2">
					<div className="flex items-center gap-2 text-[11px]">
						<span className="inline-flex items-center gap-1.5 font-semibold tracking-tight opacity-90">
							<span
								className="flex h-5 w-5 items-center justify-center rounded-md border"
								style={{
									borderColor: "var(--desk-accent-border)",
									backgroundColor: "var(--desk-accent-soft)",
									color: "var(--desk-accent)",
								}}
							>
								<ExpandIcon className="h-3 w-3 stroke-[2.25]" />
							</span>
							<span className="hidden sm:inline">Second Phone</span>
						</span>

						{wakeStatus !== "unsupported" && (
							<button
								type="button"
								onClick={() => updatePref("aodEnabled", !prefs.aodEnabled)}
								className={cn(
									"desk-btn inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-medium",
									night
										? "border-red-900/60 bg-red-950/25 text-red-400"
										: "border-white/10 bg-white/[0.04] text-white/80"
								)}
							>
								<span
									className={cn(
										"h-1.5 w-1.5 rounded-full",
										wakeStatus === "active"
											? night
												? "bg-red-500"
												: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
											: "bg-amber-400"
									)}
								/>
								<span>{wakeStatus === "active" ? "AOD" : "Awake"}</span>
							</button>
						)}

						{isOffline && (
							<span className="inline-flex items-center gap-1 rounded-full border border-amber-400/35 bg-amber-400/15 px-2 py-0.5 font-medium text-amber-300">
								<WifiOffIcon className="h-3 w-3" />
								Offline
							</span>
						)}

						{triggeredAlertCount > 0 && (
							<button
								type="button"
								onClick={() => navigate(getPagePath($router, "home"))}
								className="desk-btn inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-medium text-rose-300"
							>
								<AlertTriangleIcon className="h-3 w-3" />
								{triggeredAlertCount}
							</button>
						)}
					</div>

					<div className="flex items-center gap-1.5 text-[11px]">
						<div
							className={cn(
								"inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5",
								night ? "border-red-900/50 bg-red-950/20" : "border-white/10 bg-white/[0.04]"
							)}
						>
							{PALETTES.map((p) => {
								const selected = prefs.palette === p.id
								return (
									<button
										key={p.id}
										type="button"
										aria-pressed={selected}
										aria-label={p.label}
										title={p.label}
										onClick={() => updatePref("palette", p.id)}
										className={cn(
											"desk-btn flex h-4 w-4 items-center justify-center rounded-full",
											selected ? "ring-1 ring-white/80 ring-offset-1 ring-offset-black" : "opacity-50"
										)}
									>
										<span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.dot }} />
									</button>
								)
							})}
						</div>
						<button
							type="button"
							onClick={() => updatePref("hour24", !prefs.hour24)}
							className={cn(
								"desk-btn rounded-full border px-2 py-0.5 font-medium tabular-nums",
								night ? "border-red-900/50 bg-red-950/20 text-red-400" : "border-white/10 bg-white/[0.04] text-white/80"
							)}
						>
							{prefs.hour24 ? "24H" : "12H"}
						</button>
						{!night && (
							<button
								type="button"
								onClick={() => updatePref("showSeconds", !prefs.showSeconds)}
								className={cn(
									"desk-btn inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium",
									prefs.showSeconds ? "text-white" : "border-white/10 bg-white/[0.04] text-white/65"
								)}
								style={
									prefs.showSeconds
										? {
												borderColor: "var(--desk-accent-border)",
												backgroundColor: "var(--desk-accent-soft)",
												color: "var(--desk-accent)",
											}
										: undefined
								}
							>
								<ClockIcon className="h-3 w-3" />
								<span>Sec</span>
							</button>
						)}
						{typeof document !== "undefined" && document.fullscreenEnabled && (
							<button
								type="button"
								onClick={toggleFullscreen}
								aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
								className={cn(
									"desk-btn hidden sm:inline-flex items-center justify-center rounded-full border p-1",
									night
										? "border-red-900/50 bg-red-950/20 text-red-300"
										: "border-white/10 bg-white/[0.04] text-white/80"
								)}
							>
								{isFullscreen ? <Minimize2Icon className="h-3 w-3" /> : <Maximize2Icon className="h-3 w-3" />}
							</button>
						)}
						<button
							type="button"
							onClick={() => navigate(getPagePath($router, "home"))}
							className={cn(
								"desk-btn inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium",
								night ? "border-red-800/60 bg-red-950/35 text-red-300" : "border-white/15 bg-white/10 text-white"
							)}
						>
							<LayoutDashboardIcon className="h-3 w-3" />
							<span>Admin</span>
						</button>
					</div>
				</header>

				{/* Horizontal-First Futuristic Cockpit: exact 100% height fit, zero overlap */}
				<main className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 landscape:grid-cols-[1.25fr_1fr] md:grid-cols-[1.25fr_1fr] sm:gap-4">
					{/* Left Column: Commanding Hero Clock + Sleek Telemetry Strip */}
					<section className="flex min-h-0 flex-col justify-between gap-2.5">
						{/* Hero Clock */}
						<div className="desk-stagger-2 flex min-h-0 flex-1 flex-col justify-center select-none px-1">
							<div className="flex items-center justify-between gap-2">
								<span
									className="text-[10px] font-semibold uppercase tracking-[0.2em] sm:text-xs"
									style={{ color: "var(--desk-accent)" }}
								>
									{timeDisplay.greeting} · {dateHeading}
								</span>
								<span className="text-[10px] font-medium tabular-nums opacity-40">
									W{isoWeek} · {timeDisplay.dayProgress}%
								</span>
							</div>

							<div className="mt-1 flex items-baseline gap-2">
								<time
									dateTime={now.toISOString()}
									className={cn(
										"desk-clock font-semibold",
										"text-[clamp(3.75rem,16vw,7.25rem)] landscape:text-[clamp(3.5rem,25dvh,7.25rem)]",
										night ? "text-red-500" : "text-white"
									)}
								>
									<RollingText value={timeDisplay.main} />
								</time>
								<div className="flex flex-col justify-end pb-1">
									{effectiveShowSeconds && (
										<span className="text-xl font-medium tabular-nums text-white/45 sm:text-2xl">
											:<RollingText value={timeDisplay.secs} />
										</span>
									)}
									{timeDisplay.period && (
										<span
											className={cn(
												"text-sm font-semibold tracking-wider sm:text-lg",
												night ? "text-red-400/70" : "text-white/50"
											)}
										>
											{timeDisplay.period}
										</span>
									)}
								</div>
							</div>

							{/* Razor-thin day progress line */}
							<div
								className={cn(
									"mt-2 h-[2px] w-full overflow-hidden rounded-full",
									night ? "bg-red-950/60" : "bg-white/[0.08]"
								)}
							>
								<div
									className="desk-bar-fill h-full w-full rounded-full"
									style={{
										transform: `scaleX(${timeDisplay.dayProgress / 100})`,
										backgroundImage: `linear-gradient(90deg, ${activePalette.accent}, ${activePalette.accent2})`,
									}}
								/>
							</div>
						</div>

						{/* Live Telemetry Dock */}
						<div
							className={cn(
								"desk-stagger-3 desk-card shrink-0 rounded-2xl border p-2.5 sm:p-3.5",
								night ? "border-red-950/80" : "border-white/[0.09]"
							)}
						>
							{activeSystem ? (
								<>
									<div className="mb-2 flex items-center justify-between gap-2">
										<button
											type="button"
											onClick={() => navigate(getPagePath($router, "system", { id: activeSystem.id }))}
											className="desk-btn flex min-w-0 items-center gap-1.5 text-left"
										>
											<span
												className={cn(
													"h-2 w-2 shrink-0 rounded-full",
													activeSystem.status === "up"
														? night
															? "bg-red-500"
															: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]"
														: "bg-rose-500"
												)}
											/>
											<span className="truncate text-xs font-semibold tracking-tight sm:text-sm">
												{activeSystem.name}
											</span>
											<ArrowUpRightIcon className="h-3 w-3 shrink-0 opacity-45" />
										</button>

										<div className="flex shrink-0 items-center gap-2 text-[10px] tabular-nums opacity-55">
											{tempStr && (
												<span className="inline-flex items-center gap-0.5">
													<ThermometerIcon className="h-3 w-3" />
													{tempStr}
												</span>
											)}
											<span>Up {formatUptime(activeSystem.info?.u ?? 0)}</span>
										</div>
									</div>

									<div className="grid grid-cols-2 gap-1.5 sm:gap-2">
										<MetricCell
											label="CPU"
											value={activeSystem.info?.cpu ?? 0}
											icon={<CpuIcon className="h-3 w-3" />}
											nightMode={night}
											accentHex={activePalette.accent}
											history={activeHistory?.cpu}
										/>
										<MetricCell
											label="RAM"
											value={activeSystem.info?.mp ?? 0}
											icon={<MemoryStickIcon className="h-3 w-3" />}
											nightMode={night}
											accentHex={activePalette.accent2}
											history={activeHistory?.ram}
										/>
										{activeSystem.info?.g !== undefined ? (
											<MetricCell
												label="GPU"
												value={activeSystem.info.g}
												icon={<ZapIcon className="h-3 w-3" />}
												nightMode={night}
												accentHex={activePalette.accent}
											/>
										) : (
											<MetricCell
												label="Disk"
												value={activeSystem.info?.dp ?? 0}
												icon={<HardDriveIcon className="h-3 w-3" />}
												nightMode={night}
												accentHex={activePalette.accent}
											/>
										)}
										<MetricCell
											label={activeSystem.info?.g !== undefined ? "Disk" : "Load"}
											value={
												activeSystem.info?.g !== undefined
													? (activeSystem.info?.dp ?? 0)
													: Math.min(100, Math.round((activeSystem.info?.la?.[0] ?? 0) * 10))
											}
											icon={<HardDriveIcon className="h-3 w-3" />}
											nightMode={night}
											accentHex={activePalette.accent2}
										/>
									</div>
								</>
							) : (
								<div className="flex items-center justify-between gap-2 py-1 text-xs">
									<div className="min-w-0">
										<p className="font-medium opacity-85">Waiting for host agent...</p>
										<p className="truncate text-[11px] opacity-45">
											Run scripts/start.fish to stream live PC telemetry.
										</p>
									</div>
									<button
										type="button"
										onClick={() => navigate(getPagePath($router, "home"))}
										className="desk-btn shrink-0 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white"
									>
										Admin
									</button>
								</div>
							)}
						</div>
					</section>

					{/* Right Column: Zero-Overlap Precision Month Calendar */}
					<section
						onPointerDown={onCalendarPointerDown}
						onPointerMove={onCalendarPointerMove}
						onPointerUp={onCalendarPointerUp}
						onPointerCancel={onCalendarPointerUp}
						style={{
							touchAction: "pan-y",
							transform: calDragX ? `translate3d(${calDragX}px, 0, 0)` : undefined,
							transition: calDragX ? "none" : "transform 220ms var(--ease-apple-out)",
						}}
						className={cn(
							"desk-stagger-4 desk-card relative flex min-h-0 flex-col rounded-2xl border p-2.5 sm:p-3.5",
							night ? "border-red-950/80" : "border-white/[0.09]"
						)}
					>
						{/* Calendar Header */}
						<div className="mb-1 flex shrink-0 items-center justify-between gap-1">
							<h2 className="truncate text-xs font-semibold tracking-tight sm:text-sm">{monthLabel}</h2>
							<div className="flex items-center gap-0.5">
								<button
									type="button"
									onClick={() => stepMonth(-1)}
									aria-label="Previous month"
									className="desk-btn rounded-full p-1"
								>
									<ChevronLeftIcon className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									onClick={jumpToday}
									className={cn(
										"desk-btn rounded-full border px-2 py-0.5 text-[10px] font-medium",
										night
											? "border-red-900/60 bg-red-950/30 text-red-300"
											: "border-white/12 bg-white/[0.06] text-white/85"
									)}
								>
									Today
								</button>
								<button
									type="button"
									onClick={() => stepMonth(1)}
									aria-label="Next month"
									className="desk-btn rounded-full p-1"
								>
									<ChevronRightIcon className="h-3.5 w-3.5" />
								</button>
								<button
									type="button"
									onClick={() => setShowNoteModal((v) => !v)}
									aria-label="Day notes"
									title="Notes for selected day"
									className={cn(
										"desk-btn ms-0.5 inline-flex items-center gap-0.5 rounded-full border px-2 py-0.5 text-[10px] font-medium",
										selectedNotes.length > 0
											? "border-sky-400/40 bg-sky-400/15 text-sky-300"
											: night
												? "border-red-900/50 bg-red-950/25 text-red-300"
												: "border-white/10 bg-white/[0.05] text-white/75"
									)}
								>
									<PlusIcon className="h-2.5 w-2.5" />
									{selectedNotes.length > 0 ? selectedNotes.length : "Note"}
								</button>
							</div>
						</div>

						{/* Weekday header */}
						<div className="grid shrink-0 grid-cols-7 text-center text-[9px] font-semibold uppercase tracking-[0.14em] opacity-35">
							{weekdayHeaders.map((dayName, idx) => (
								<div key={`${dayName}-${idx}`} className="py-0.5">
									{dayName}
								</div>
							))}
						</div>

						{/* 6-row grid: strictly contained cells so numbers NEVER overlap vertically */}
						<div
							key={`${viewYear}-${viewMonth}`}
							className={cn(
								"grid min-h-0 flex-1 grid-cols-7 grid-rows-6 place-items-center text-center",
								monthDir === "next" && "desk-month-next",
								monthDir === "prev" && "desk-month-prev"
							)}
						>
							{calendarCells.map(({ date, inMonth }) => {
								const key = toDateKey(date)
								const isToday = key === liveTodayKey
								const isSelected = key === selectedKey
								const dayNotes = notes[key] ?? []
								const hasPendingNotes = dayNotes.some((n) => !n.done)
								const hasDoneOnly = dayNotes.length > 0 && !hasPendingNotes

								return (
									<button
										key={key}
										type="button"
										onClick={() => {
											setSelectedDate(date)
											if (!inMonth) {
												setMonthDir(
													date.year > viewYear || (date.year === viewYear && date.month > viewMonth) ? "next" : "prev"
												)
												setViewYear(date.year)
												setViewMonth(date.month)
											}
										}}
										className={cn(
											"desk-btn relative flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-medium tabular-nums sm:h-7 sm:w-7 sm:text-xs",
											!inMonth && "opacity-25",
											isToday
												? night
													? "bg-red-600 font-bold text-black shadow-[0_0_12px_rgba(239,68,68,0.45)]"
													: "bg-white font-bold text-black shadow-[0_0_14px_rgba(255,255,255,0.35)]"
												: isSelected
													? night
														? "border border-red-500/60 bg-red-950/60 text-red-200"
														: "border border-white/35 bg-white/15 text-white"
													: night
														? "text-red-300/90"
														: "text-white/85"
										)}
									>
										<span>{date.day}</span>
										{(hasPendingNotes || hasDoneOnly) && (
											<span
												className={cn(
													"absolute -bottom-0.5 h-1 w-1 rounded-full",
													isToday ? "bg-black" : hasDoneOnly ? "bg-white/30" : night ? "bg-red-400" : "bg-sky-400"
												)}
											/>
										)}
									</button>
								)
							})}
						</div>

						{/* Floating Note Drawer Overlay inside Calendar Card (never pushes grid off-screen!) */}
						{showNoteModal && (
							<div
								className={cn(
									"desk-reveal absolute inset-2 z-20 flex flex-col justify-between rounded-xl border p-3 backdrop-blur-xl",
									night ? "border-red-900/70 bg-black/95" : "border-white/15 bg-[#080a0f]/95"
								)}
							>
								<div className="flex items-center justify-between gap-2">
									<span className="text-xs font-semibold">
										{new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(
											new Date(selectedDate.year, selectedDate.month - 1, selectedDate.day)
										)}
									</span>
									<button
										type="button"
										onClick={() => setShowNoteModal(false)}
										className="desk-btn rounded-full border border-white/15 px-2 py-0.5 text-[10px] font-medium opacity-80"
									>
										Done
									</button>
								</div>

								<ul className="my-2 flex-1 space-y-1 overflow-y-auto">
									{selectedNotes.length === 0 ? (
										<li className="py-3 text-center text-[11px] opacity-45">No notes for this day</li>
									) : (
										selectedNotes.map((item, idx) => (
											<li
												key={`${selectedKey}-${idx}`}
												className="flex items-center justify-between gap-2 rounded-lg bg-white/[0.06] px-2 py-1 text-xs"
											>
												<button
													type="button"
													onClick={() => toggleNote(idx)}
													className="desk-btn flex min-w-0 flex-1 items-center gap-1.5 text-left"
												>
													<span
														className={cn(
															"flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
															item.done ? "border-emerald-400 bg-emerald-400 text-black" : "border-white/25"
														)}
													>
														{item.done && <CheckIcon className="h-2.5 w-2.5 stroke-[3]" />}
													</span>
													<span className={cn("truncate", item.done && "line-through opacity-45")}>{item.text}</span>
												</button>
												<button
													type="button"
													onClick={() => removeNote(idx)}
													aria-label="Delete note"
													className="desk-btn opacity-50 hover:opacity-100"
												>
													<Trash2Icon className="h-3 w-3" />
												</button>
											</li>
										))
									)}
								</ul>

								<form onSubmit={addNote} className="flex gap-1.5">
									<input
										type="text"
										value={noteDraft}
										onChange={(e) => setNoteDraft(e.target.value)}
										placeholder="Add note..."
										enterKeyHint="done"
										className="w-full rounded-lg border border-white/15 bg-black px-2.5 py-1 text-base text-white outline-none placeholder:text-white/35"
									/>
									<button
										type="submit"
										className="desk-btn shrink-0 rounded-lg bg-white px-2.5 py-1 text-xs font-semibold text-black"
									>
										Add
									</button>
								</form>
							</div>
						)}
					</section>
				</main>
			</div>
		</div>
	)
})
