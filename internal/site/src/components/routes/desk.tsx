import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import {
	CalendarIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	ExpandIcon,
	MoonIcon,
	NotebookPenIcon,
	PanelRightCloseIcon,
	PlusIcon,
	SunIcon,
	Trash2Icon,
	WifiOffIcon,
	XIcon,
} from "lucide-react"
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { $router, navigate, prependBasePath } from "@/components/router"
import { Unit } from "@/lib/enums"
import { $appForeground } from "@/lib/foreground"
import { $alerts, $systems, $userSettings } from "@/lib/stores"
import { setRealtimeLowPower } from "@/lib/systemsManager"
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

interface DeskPrefs {
	hour24: boolean
	showSeconds: boolean
	nightMode: boolean
	mondayFirst: boolean
	aodEnabled: boolean
	calendarCollapsed: boolean
}

const PREFS_KEY = "second-phone-desk-prefs-v3"
const NOTES_KEY = "second-phone-desk-notes-v2"

const DEFAULT_PREFS: DeskPrefs = {
	hour24: true,
	showSeconds: false,
	nightMode: false,
	mondayFirst: true,
	aodEnabled: true,
	calendarCollapsed: false,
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

function formatTemp(celsius: number | undefined, unitTemp: Unit | undefined): string | null {
	if (celsius === undefined || celsius === null || Number.isNaN(celsius)) return null
	return unitTemp === Unit.Fahrenheit ? `${Math.round((celsius * 9) / 5 + 32)}°F` : `${Math.round(celsius)}°C`
}

function useSmartClock(showSeconds: boolean, running: boolean): Date {
	const [now, setNow] = useState(() => new Date())
	const foreground = useStore($appForeground)

	useEffect(() => {
		if (!foreground || !running) return // fully stopped while backgrounded, off-screen, or in pure black sleep
		let timerId: number | undefined
		const schedule = () => {
			const current = new Date()
			setNow(current)
			const delay = showSeconds
				? 1000 - current.getMilliseconds() + 15
				: 60_000 - (current.getSeconds() * 1000 + current.getMilliseconds()) + 25
			timerId = window.setTimeout(schedule, delay)
		}
		schedule()
		return () => {
			window.clearTimeout(timerId)
		}
	}, [showSeconds, foreground, running])

	return now
}

/**
 * Hybrid Keep-Awake hook for iOS Safari (works on BOTH HTTPS and plain LAN HTTP):
 * - Uses native Screen Wake Lock API when in a secure context (HTTPS).
 * - Falls back to a 6KB 10s 32x32 baseline H.264 + silent AAC video loop on plain HTTP.
 *   iOS 16.4+/17/18 WebKit requires a visible (>=10px, opacity > 0) unmuted media element
 *   started inside a click/touchend user gesture to hold the display-sleep power assertion.
 */
function useKeepAwake(enabled: boolean): {
	awake: boolean
	armNow: () => void
	videoRef: React.RefObject<HTMLVideoElement | null>
} {
	const sentinelRef = useRef<WakeLockSentinel | null>(null)
	const videoRef = useRef<HTMLVideoElement | null>(null)
	const armRef = useRef<() => void>(() => {})
	const [awake, setAwake] = useState(false)
	const foreground = useStore($appForeground)

	useEffect(() => {
		if (!enabled || !foreground) {
			// AOD disabled or app left: release every keep-awake assertion immediately so iOS sleeps normally
			armRef.current = () => {}
			sentinelRef.current?.release().catch(() => {})
			sentinelRef.current = null
			videoRef.current?.pause()
			setAwake(false)
			return
		}
		let active = true

		const tryWake = async (fromGesture: boolean) => {
			if (!active || document.visibilityState !== "visible") return
			// 1. Try native Screen Wake Lock API (HTTPS / localhost)
			if ("wakeLock" in navigator) {
				try {
					if (!sentinelRef.current || sentinelRef.current.released) {
						const sentinel = await navigator.wakeLock.request("screen")
						sentinelRef.current = sentinel
						sentinel.addEventListener("release", () => {
							if (sentinelRef.current === sentinel) sentinelRef.current = null
							if (active) setAwake(false)
						})
					}
					if (active) setAwake(true)
					return
				} catch {
					// Fall through to iOS HTTP video keep-awake
				}
			}
			// 2. Fallback: play 10s 32x32 silent-AAC video loop (unmuted on user gesture for iOS assertion)
			const video = videoRef.current
			if (video) {
				try {
					if (fromGesture) {
						video.muted = false
						video.volume = 0.01
					}
					if (video.paused) {
						await video.play()
					}
					// Only mark AOD active once unmuted playback is actually running (or after gesture)
					if (active && !video.paused && !video.muted) {
						setAwake(true)
					}
				} catch {
					// If unmuted autoplay was blocked before gesture, keep waiting for first tap
					if (active) setAwake(false)
				}
			}
		}

		armRef.current = () => {
			tryWake(true)
		}
		tryWake(false)

		const onGesture = () => {
			tryWake(true)
		}
		document.addEventListener("click", onGesture, { passive: true })
		document.addEventListener("touchend", onGesture, { passive: true })
		return () => {
			active = false
			armRef.current = () => {}
			document.removeEventListener("click", onGesture)
			document.removeEventListener("touchend", onGesture)
			sentinelRef.current?.release().catch(() => {})
			sentinelRef.current = null
			videoRef.current?.pause()
		}
	}, [enabled, foreground])

	return { awake, armNow: () => armRef.current(), videoRef }
}

type IdleStage = "awake" | "dimmed" | "blackout"

/**
 * 3-stage OLED screen protection:
 * - awake (0..45s): full brightness + live telemetry
 * - dimmed (45s..5m): low-luminance OLED AOD + Wi-Fi radio sleep
 * - blackout (5m+): pure #000000 OLED screen-off while keeping iOS awake so a single tap
 *   wakes straight back to the page instead of the iOS Lock Screen
 */
function useIdlePowerStage(
	disabled: boolean,
	dimAfterMs = 45_000,
	blackoutAfterMs = 300_000
): { stage: IdleStage; wakeNow: () => void } {
	const [stage, setStage] = useState<IdleStage>("awake")
	const resetRef = useRef<() => void>(() => {})
	const foreground = useStore($appForeground)

	useEffect(() => {
		if (disabled || !foreground) {
			// no idle timers at all while disabled or while the app is in the background
			setStage("awake")
			return
		}
		let dimTimer: number | undefined
		let blackoutTimer: number | undefined
		const reset = () => {
			setStage("awake")
			window.clearTimeout(dimTimer)
			window.clearTimeout(blackoutTimer)
			dimTimer = window.setTimeout(() => setStage("dimmed"), dimAfterMs)
			blackoutTimer = window.setTimeout(() => setStage("blackout"), blackoutAfterMs)
		}
		resetRef.current = reset
		reset()
		window.addEventListener("pointerdown", reset, { passive: true })
		window.addEventListener("keydown", reset, { passive: true })
		return () => {
			window.clearTimeout(dimTimer)
			window.clearTimeout(blackoutTimer)
			window.removeEventListener("pointerdown", reset)
			window.removeEventListener("keydown", reset)
		}
	}, [disabled, foreground, dimAfterMs, blackoutAfterMs])

	return { stage, wakeNow: () => resetRef.current() }
}

/** Subtle OLED burn-in protection: GPU-composited +/-2px shift every 3 minutes */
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

function useOledPixelShift(running: boolean): readonly [number, number] {
	const [idx, setIdx] = useState(0)
	const foreground = useStore($appForeground)
	useEffect(() => {
		const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
		if (reduced || !foreground || !running) return
		const id = window.setInterval(() => {
			setIdx((prev) => (prev + 1) % PIXEL_OFFSETS.length)
		}, 180_000)
		return () => window.clearInterval(id)
	}, [foreground, running])
	return PIXEL_OFFSETS[idx]
}

function rubberband(overshoot: number, dimension: number, constant = 0.32): number {
	return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

const RollingText = memo(({ value, className }: { value: string; className?: string }) => (
	<span className={cn("inline-flex items-baseline", className)}>
		{value.split("").map((ch, pos) => (
			<span key={`${pos}-${ch}`} className={ch === ":" ? "mx-[0.03em] opacity-35" : "desk-digit-tick"}>
				{ch}
			</span>
		))}
	</span>
))

/** Whisper-quiet monochrome telemetry readout (no boxes, no rainbow bars) */
const TelemetryStat = memo(({ label, value }: { label: string; value: number }) => {
	const clamped = Math.max(0, Math.min(100, Math.round(value)))
	return (
		<div className="flex min-w-0 flex-col gap-1">
			<div className="flex items-baseline justify-between gap-1 whitespace-nowrap sm:gap-2">
				<span className="text-[9px] font-medium uppercase tracking-[0.2em]" style={{ color: "var(--desk-muted)" }}>
					{label}
				</span>
				<span className="text-xs font-medium tabular-nums sm:text-sm">{clamped}%</span>
			</div>
			<div className="h-[1.5px] w-full overflow-hidden rounded-full bg-white/[0.08]">
				<div
					className="desk-bar-fill h-full w-full rounded-full"
					style={{
						transform: `scaleX(${clamped / 100})`,
						backgroundColor: clamped >= 85 ? "var(--desk-accent)" : "var(--desk-ink)",
						opacity: clamped >= 85 ? 0.95 : 0.45,
					}}
				/>
			</div>
		</div>
	)
})

export default memo(function DeskView({ active = true }: { active?: boolean }) {
	const systems = useStore($systems)
	const alerts = useStore($alerts)
	const { unitTemp } = useStore($userSettings, { keys: ["unitTemp"] })

	const [prefs, setPrefs] = useState<DeskPrefs>(loadPrefs)
	const [isOffline, setIsOffline] = useState(typeof navigator !== "undefined" ? !navigator.onLine : false)

	const today = getTodayPlain()
	const [viewYear, setViewYear] = useState(today.year)
	const [viewMonth, setViewMonth] = useState(today.month)
	const [monthDir, setMonthDir] = useState<"next" | "prev" | null>(null)
	const [selectedDate, setSelectedDate] = useState<PlainDate>(today)
	const [notes, setNotes] = useState<Record<string, DeskNote[]>>(loadNotes)
	const [noteDraft, setNoteDraft] = useState("")
	const [notesOpen, setNotesOpen] = useState(false)
	const [calDragX, setCalDragX] = useState(0)
	const swipeRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startTime: number
		locked: "x" | "y" | null
	} | null>(null)

	const [aodBanner, setAodBanner] = useState<string | null>(null)
	const aodBannerTimerRef = useRef<number | undefined>(undefined)
	const tripleTapTimesRef = useRef<number[]>([])

	const { awake, armNow, videoRef } = useKeepAwake(prefs.aodEnabled)
	const { stage: idleStage, wakeNow } = useIdlePowerStage(!active || notesOpen || !prefs.aodEnabled, 45_000, 300_000)
	const isDimmed = idleStage !== "awake"
	const isBlackout = idleStage === "blackout"
	const [shiftX, shiftY] = useOledPixelShift(active && !isBlackout)

	const showAodBanner = useCallback((msg: string) => {
		setAodBanner(msg)
		window.clearTimeout(aodBannerTimerRef.current)
		aodBannerTimerRef.current = window.setTimeout(() => setAodBanner(null), 1600)
	}, [])

	useEffect(() => () => window.clearTimeout(aodBannerTimerRef.current), [])

	const toggleAod = useCallback(() => {
		setPrefs((prev) => {
			const nextEnabled = !prev.aodEnabled
			const next = { ...prev, aodEnabled: nextEnabled }
			savePrefs(next)
			showAodBanner(nextEnabled ? "AOD Enabled" : "AOD Off")
			return next
		})
	}, [showAodBanner])

	const handleDeskSurfaceClick = useCallback(
		(e: React.MouseEvent<HTMLDivElement>) => {
			const target = e.target
			if (
				target instanceof HTMLElement &&
				target.closest("button, a, input, textarea, select, [data-swipe-ignore='true']")
			) {
				return
			}
			const nowMs = performance.now()
			const taps = tripleTapTimesRef.current.filter((t) => nowMs - t < 550)
			taps.push(nowMs)
			if (taps.length >= 3) {
				tripleTapTimesRef.current = []
				toggleAod()
			} else {
				tripleTapTimesRef.current = taps
			}
		},
		[toggleAod]
	)

	useEffect(() => {
		setRealtimeLowPower(isDimmed, isBlackout)
		return () => setRealtimeLowPower(false, false)
	}, [isDimmed, isBlackout])

	useEffect(() => {
		const onOnline = () => setIsOffline(false)
		const onOffline = () => setIsOffline(true)
		window.addEventListener("online", onOnline)
		window.addEventListener("offline", onOffline)
		return () => {
			window.removeEventListener("online", onOnline)
			window.removeEventListener("offline", onOffline)
		}
	}, [])

	const night = prefs.nightMode
	const effectiveShowSeconds = prefs.showSeconds && !night && !isDimmed
	const now = useSmartClock(effectiveShowSeconds, active && !isBlackout)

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
		if (prefs.hour24) {
			return { main: `${String(rawHours).padStart(2, "0")}:${mins}`, secs, period: "", dayProgress }
		}
		const period = rawHours >= 12 ? "PM" : "AM"
		const h12 = rawHours % 12 || 12
		return { main: `${h12}:${mins}`, secs, period, dayProgress }
	}, [now, prefs.hour24])

	const dateLine = useMemo(() => {
		const weekday = new Intl.DateTimeFormat(undefined, { weekday: "long" }).format(now)
		const dayMonth = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(now)
		return `${weekday} · ${dayMonth}`
	}, [liveTodayKey])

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
		const targetCount = cells.length <= 35 ? 35 : 42
		let nextDay = 1
		while (cells.length < targetCount) {
			cells.push({ date: { year: nextYear, month: nextMonth, day: nextDay++ }, inMonth: false })
		}
		return { cells, rows: targetCount / 7 }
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

	const lastDayTapRef = useRef<{ key: string; time: number } | null>(null)

	const jumpToday = () => {
		setMonthDir(null)
		setViewYear(liveToday.year)
		setViewMonth(liveToday.month)
		setSelectedDate(liveToday)
	}

	const onCalendarPointerDown = (e: React.PointerEvent<HTMLElement>) => {
		if (swipeRef.current || e.button !== 0) return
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
	const isViewingToday = viewYear === liveToday.year && viewMonth === liveToday.month && selectedKey === liveTodayKey
	const selectedNotes = notes[selectedKey] ?? []
	const selectedDateLabel = useMemo(
		() =>
			new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(
				new Date(selectedDate.year, selectedDate.month - 1, selectedDate.day)
			),
		[selectedDate.year, selectedDate.month, selectedDate.day]
	)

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
		// biome-ignore lint/a11y/noStaticElementInteractions: triple-tap background gesture toggles Always-On Display
		// biome-ignore lint/a11y/useKeyWithClickEvents: keyboard users toggle via the AOD badge button in the header
		<div
			onClick={handleDeskSurfaceClick}
			className="desk-surface relative flex flex-col justify-between overflow-x-hidden overflow-y-auto landscape:overflow-hidden"
			data-night={night ? "true" : "false"}
			data-dimmed={isDimmed ? "true" : "false"}
			data-centered={prefs.calendarCollapsed ? "true" : "false"}
		>
			{/* 32x32 silent-AAC baseline video loop at 1% opacity on OLED black for iOS HTTP keep-awake */}
			{/* biome-ignore lint/a11y/useMediaCaption: silent keep-awake video for iOS display assertion */}
			<video
				ref={videoRef}
				src={prependBasePath("/static/wake.mp4?v=3")}
				loop
				playsInline
				preload="auto"
				tabIndex={-1}
				aria-hidden="true"
				className="pointer-events-none fixed left-0 top-0 size-8 opacity-[0.01]"
			/>
			<div
				className={cn(
					"flex h-full min-h-0 w-full flex-1 flex-col justify-between",
					"pt-[max(0.85rem,calc(env(safe-area-inset-top,0px)+0.25rem))] pb-[max(1rem,calc(env(safe-area-inset-bottom,0px)+0.5rem))]",
					"pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))] sm:pl-[max(1.5rem,env(safe-area-inset-left,0px))] sm:pr-[max(1.5rem,env(safe-area-inset-right,0px))]"
				)}
				style={{
					transform: `translate3d(${shiftX}px, ${shiftY}px, 0)`,
					opacity: isBlackout ? 0 : isDimmed ? 0.24 : night ? 0.78 : 1,
					transition: isDimmed
						? "transform 1.2s ease-in-out, opacity 900ms ease"
						: "transform 1.2s ease-in-out, opacity 240ms cubic-bezier(0.23, 1, 0.32, 1)",
				}}
			>
				{/* Whisper-quiet luxury top bar — fades out completely in dimmed AOD mode */}
				<header
					className={cn(
						"desk-stagger-1 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-2 transition-opacity duration-500 sm:flex-nowrap sm:gap-x-4",
						isDimmed && "pointer-events-none opacity-0"
					)}
				>
					<div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
						<span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[11px] font-medium tracking-[0.18em] uppercase opacity-55">
							<ExpandIcon className="h-3.5 w-3.5 shrink-0 stroke-[1.75]" aria-hidden="true" />
							<span className="hidden sm:inline">Second Phone</span>
						</span>
						<button
							type="button"
							onClick={() => {
								if (prefs.aodEnabled && !awake) {
									armNow()
									showAodBanner("AOD Armed")
								} else {
									toggleAod()
								}
							}}
							title="Tap or triple-tap screen to toggle Always-On Display"
							className={cn(
								"desk-btn desk-hit inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] touch-manipulation",
								prefs.aodEnabled && awake
									? "border-[#d8c39e]/35 bg-[#d8c39e]/10 text-[#d8c39e]"
									: prefs.aodEnabled
										? "border-white/20 bg-white/[0.06] text-[#f5f4f0]/80"
										: "border-white/[0.1] bg-white/[0.02] text-white/40"
							)}
						>
							<span
								className={cn(
									"size-1.5 shrink-0 rounded-full",
									prefs.aodEnabled && awake
										? "bg-[#d8c39e] shadow-[0_0_6px_rgba(216,195,158,0.8)]"
										: prefs.aodEnabled
											? "bg-[#f5f4f0]/75"
											: "border border-white/35 bg-transparent"
								)}
							/>
							<span className="whitespace-nowrap">{!prefs.aodEnabled ? "AOD OFF" : awake ? "AOD ON" : "AOD · TAP"}</span>
						</button>
						{isOffline && (
							<span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.16em] opacity-60">
								<WifiOffIcon className="h-3 w-3 shrink-0" aria-hidden="true" />
								Offline
							</span>
						)}
						{triggeredAlertCount > 0 && (
							<button
								type="button"
								onClick={() => navigate(getPagePath($router, "home"))}
								className="desk-btn shrink-0 whitespace-nowrap text-[10px] font-medium uppercase tracking-[0.16em]"
								style={{ color: "var(--desk-accent)" }}
							>
								· {triggeredAlertCount} Alert{triggeredAlertCount > 1 ? "s" : ""}
							</button>
						)}
					</div>

					<nav className="flex shrink-0 items-center gap-2.5 text-[11px] font-medium tracking-[0.12em] uppercase sm:gap-4">
						<button
							type="button"
							onClick={() => updatePref("hour24", !prefs.hour24)}
							className="desk-btn desk-hit shrink-0 whitespace-nowrap opacity-45"
						>
							{prefs.hour24 ? "24H" : "12H"}
						</button>
						{!night && (
							<button
								type="button"
								onClick={() => updatePref("showSeconds", !prefs.showSeconds)}
								className={cn("desk-btn desk-hit shrink-0 whitespace-nowrap", prefs.showSeconds ? "opacity-95" : "opacity-45")}
							>
								Sec
							</button>
						)}
						<button
							type="button"
							aria-label="Notes"
							onClick={() => setNotesOpen(true)}
							className={cn(
								"desk-btn desk-hit inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap",
								selectedNotes.length > 0 ? "opacity-90" : "opacity-45"
							)}
						>
							<NotebookPenIcon className="h-3.5 w-3.5 shrink-0 stroke-[1.6]" aria-hidden="true" />
							<span className="hidden min-[380px]:inline">Notes</span>
							{selectedNotes.length > 0 && <span className="tabular-nums">({selectedNotes.length})</span>}
						</button>
						<button
							type="button"
							onClick={() => updatePref("calendarCollapsed", !prefs.calendarCollapsed)}
							aria-label={prefs.calendarCollapsed ? "Show calendar" : "Hide calendar"}
							aria-expanded={!prefs.calendarCollapsed}
							title={prefs.calendarCollapsed ? "Show calendar" : "Collapse calendar"}
							className={cn(
								"desk-btn desk-hit inline-flex shrink-0 items-center justify-center transition-colors touch-manipulation",
								prefs.calendarCollapsed
									? "rounded-full border border-[#d8c39e]/35 bg-[#d8c39e]/10 px-2 py-1 text-[#d8c39e]"
									: "p-1 opacity-45 hover:opacity-90"
							)}
						>
							<CalendarIcon className="h-3.5 w-3.5 shrink-0 stroke-[1.6]" aria-hidden="true" />
						</button>
						<button
							type="button"
							onClick={() => updatePref("nightMode", !night)}
							aria-label={night ? "Day mode" : "Night mode"}
							className="desk-btn desk-hit shrink-0 p-1 opacity-45"
						>
							{night ? (
								<SunIcon className="h-3.5 w-3.5 shrink-0 stroke-[1.6]" aria-hidden="true" />
							) : (
								<MoonIcon className="h-3.5 w-3.5 shrink-0 stroke-[1.6]" aria-hidden="true" />
							)}
						</button>
					</nav>
				</header>

				{/* Balanced Editorial Split (or Centered Clock-Only StandBy when calendar is collapsed) */}
				<main
					className={cn(
						"grid min-h-0 flex-1 grid-cols-1 items-center py-2",
						!prefs.calendarCollapsed && "gap-4 sm:gap-6 landscape:grid-cols-[1.28fr_1fr] md:grid-cols-[1.28fr_1fr]"
					)}
				>
					{/* Left (or Centered) — Architectural Timepiece + Minimal Hairline Telemetry */}
					<section
						className={cn(
							"flex h-full min-h-0 flex-col justify-between",
							prefs.calendarCollapsed && "mx-auto w-full max-w-2xl"
						)}
					>
						<div className="desk-stagger-2 flex min-h-0 flex-1 flex-col items-center justify-center text-center select-none">
							<p
								className="text-[10px] font-medium uppercase tracking-[0.28em] sm:text-xs"
								style={{ color: "var(--desk-muted)" }}
							>
								{dateLine}
							</p>

							<div className="mt-2 flex items-baseline justify-center gap-2.5">
								<time
									dateTime={now.toISOString()}
									className={cn(
										"desk-clock font-extralight",
										prefs.calendarCollapsed
											? "text-[clamp(4.25rem,1.5rem+14vw,9.5rem)] landscape:text-[clamp(4.75rem,1.5rem+34dvh,10.5rem)]"
											: "text-[clamp(3.75rem,1.25rem+13vw,8.5rem)] landscape:text-[clamp(4.25rem,1.25rem+28dvh,9.5rem)]"
									)}
								>
									<RollingText value={timeDisplay.main} />
								</time>
								{(effectiveShowSeconds || timeDisplay.period) && (
									<div className="flex flex-col justify-end pb-2 text-left">
										{effectiveShowSeconds && (
											<span
												className="text-xl font-light tabular-nums sm:text-2xl"
												style={{ color: "var(--desk-muted)" }}
											>
												<RollingText value={timeDisplay.secs} />
											</span>
										)}
										{timeDisplay.period && (
											<span
												className="text-xs font-medium tracking-[0.22em] sm:text-sm"
												style={{ color: "var(--desk-muted)" }}
											>
												{timeDisplay.period}
											</span>
										)}
									</div>
								)}
							</div>

							<div className="mt-3 flex w-44 items-center gap-3 sm:w-56">
								<div className="h-[1px] flex-1 overflow-hidden rounded-full bg-white/[0.1]">
									<div
										className="desk-bar-fill h-full w-full"
										style={{
											transform: `scaleX(${timeDisplay.dayProgress / 100})`,
											backgroundColor: "var(--desk-accent)",
										}}
									/>
								</div>
								<span
									className="text-[9px] font-medium uppercase tracking-[0.2em] tabular-nums"
									style={{ color: "var(--desk-muted)" }}
								>
									{timeDisplay.dayProgress}%
								</span>
							</div>
						</div>

						{/* Minimal Hairline Telemetry Strip — zero nested boxes, monochrome precision */}
						<div
							className={cn(
								"desk-stagger-3 shrink-0 border-t pt-3",
								prefs.calendarCollapsed && "mx-auto w-full max-w-xl"
							)}
							style={{ borderColor: "var(--desk-hairline)" }}
						>
							{activeSystem ? (
								<button
									type="button"
									onClick={() => navigate(getPagePath($router, "system", { id: activeSystem.id }))}
									className="desk-btn block w-full text-left"
								>
									<div className="mb-2.5 flex items-center justify-between gap-3">
										<div className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.2em] opacity-65">
											<span
												className="h-1.5 w-1.5 rounded-full"
												style={{
													backgroundColor: activeSystem.status === "up" ? "var(--desk-accent)" : "#ef4444",
												}}
											/>
											<span>{activeSystem.name}</span>
										</div>
										{tempStr && (
											<span
												className="text-[10px] font-medium tabular-nums tracking-[0.14em]"
												style={{ color: "var(--desk-muted)" }}
											>
												{tempStr}
											</span>
										)}
									</div>
									<div className="grid grid-cols-2 gap-x-5 gap-y-2.5 min-[380px]:grid-cols-4 min-[380px]:gap-3 sm:gap-6">
										<TelemetryStat label="CPU" value={activeSystem.info?.cpu ?? 0} />
										<TelemetryStat label="RAM" value={activeSystem.info?.mp ?? 0} />
										<TelemetryStat
											label={activeSystem.info?.g !== undefined ? "GPU" : "LOAD"}
											value={
												activeSystem.info?.g !== undefined
													? activeSystem.info.g
													: Math.min(100, Math.round((activeSystem.info?.la?.[0] ?? 0) * 10))
											}
										/>
										<TelemetryStat label="DISK" value={activeSystem.info?.dp ?? 0} />
									</div>
								</button>
							) : (
								<div className="flex items-center justify-between text-xs" style={{ color: "var(--desk-muted)" }}>
									<span className="tracking-wide">Connecting to host telemetry...</span>
									<button
										type="button"
										onClick={() => navigate(getPagePath($router, "home"))}
										className="desk-btn text-[11px] uppercase tracking-[0.16em] opacity-80"
									>
										Open Admin
									</button>
								</div>
							)}
						</div>
					</section>

					{/* Right 38% — Borderless Editorial Calendar separated by a single 1px hairline (collapsible into header icon) */}
					{!prefs.calendarCollapsed && (
					<section
						data-swipe-ignore="true"
						onPointerDown={onCalendarPointerDown}
						onPointerMove={onCalendarPointerMove}
						onPointerUp={onCalendarPointerUp}
						onPointerCancel={onCalendarPointerUp}
						style={{
							touchAction: "pan-y",
							borderColor: "var(--desk-hairline)",
							transform: calDragX ? `translate3d(${calDragX}px, 0, 0)` : undefined,
							transition: calDragX ? "none" : "transform 220ms var(--ease-apple-out)",
						}}
						className="desk-stagger-4 flex h-full min-h-0 flex-col justify-between border-t pt-4 landscape:border-t-0 landscape:pt-0 landscape:border-l landscape:pl-6 md:border-t-0 md:pt-0 md:border-l md:pl-6"
					>
						<div className="mb-2 flex shrink-0 items-center justify-between gap-2">
							<button
								type="button"
								onClick={jumpToday}
								className="desk-btn text-left text-xs font-medium tracking-[0.14em] uppercase opacity-80 sm:text-sm touch-manipulation"
							>
								{monthLabel}
							</button>
							<div className="flex items-center gap-1.5">
								{!isViewingToday && (
									<button
										type="button"
										onClick={jumpToday}
										className="desk-btn rounded-full border border-white/[0.14] bg-white/[0.06] px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.14em] text-[#d8c39e] touch-manipulation active:scale-95"
									>
										Today
									</button>
								)}
								<div className="flex items-center gap-0.5 opacity-60">
									<button
										type="button"
										onClick={() => stepMonth(-1)}
										aria-label="Previous month"
										className="desk-btn p-1 touch-manipulation"
									>
										<ChevronLeftIcon className="h-3.5 w-3.5" />
									</button>
									<button
										type="button"
										onClick={() => stepMonth(1)}
										aria-label="Next month"
										className="desk-btn p-1 touch-manipulation"
									>
										<ChevronRightIcon className="h-3.5 w-3.5" />
									</button>
									<button
										type="button"
										onClick={() => updatePref("calendarCollapsed", true)}
										aria-label="Collapse calendar"
										title="Collapse calendar"
										className="desk-btn p-1 touch-manipulation"
									>
										<PanelRightCloseIcon className="h-3.5 w-3.5" />
									</button>
								</div>
							</div>
						</div>

						<div
							className="mb-1 grid shrink-0 grid-cols-7 text-center text-[9px] font-medium uppercase tracking-[0.18em]"
							style={{ color: "var(--desk-muted)" }}
						>
							{weekdayHeaders.map((dayName, idx) => (
								<div key={`${dayName}-${idx}`} className="py-0.5">
									{dayName}
								</div>
							))}
						</div>

						<div
							key={`${viewYear}-${viewMonth}`}
							className={cn(
								"grid min-h-0 flex-1 grid-cols-7 place-items-center gap-x-1 gap-y-1 text-center",
								calendarCells.rows === 5 ? "grid-rows-5" : "grid-rows-6",
								monthDir === "next" && "desk-month-next",
								monthDir === "prev" && "desk-month-prev"
							)}
						>
							{calendarCells.cells.map(({ date, inMonth }) => {
								const key = toDateKey(date)
								const isToday = key === liveTodayKey
								const isSelected = key === selectedKey
								const dayNotes = notes[key] ?? []
								const hasNotes = dayNotes.length > 0

								return (
									<button
										key={key}
										type="button"
										onClick={() => {
											const nowMs = performance.now()
											const last = lastDayTapRef.current
											setSelectedDate(date)
											if (!inMonth) {
												setMonthDir(
													date.year > viewYear || (date.year === viewYear && date.month > viewMonth) ? "next" : "prev"
												)
												setViewYear(date.year)
												setViewMonth(date.month)
											}
											if (last && last.key === key && nowMs - last.time < 340) {
												lastDayTapRef.current = null
												setNotesOpen(true)
											} else {
												lastDayTapRef.current = { key, time: nowMs }
											}
										}}
										className={cn(
											"desk-btn relative flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-normal tabular-nums touch-manipulation sm:h-7 sm:w-7 sm:text-xs",
											!inMonth && "opacity-20",
											isToday
												? "font-semibold text-black"
												: isSelected
													? "border border-white/30 bg-white/[0.08]"
													: "opacity-80"
										)}
										style={isToday ? { backgroundColor: "var(--desk-accent)" } : undefined}
									>
										<span>{date.day}</span>
										{hasNotes && !isToday && (
											<span
												className="absolute -bottom-0.5 h-[2px] w-2 rounded-full"
												style={{ backgroundColor: "var(--desk-accent)" }}
											/>
										)}
									</button>
								)
							})}
						</div>
					</section>
					)}
				</main>
			</div>

			{/* Luxury Slide-Over Notes Sheet */}
			{notesOpen && (
				<div className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm">
					<button
						type="button"
						aria-label="Close notes backdrop"
						className="flex-1 cursor-default"
						onClick={() => setNotesOpen(false)}
					/>
					<aside
						className="desk-sheet flex h-full w-full max-w-sm flex-col justify-between border-l bg-[#070708] pt-[max(1.25rem,env(safe-area-inset-top,0px))] pb-[max(1.25rem,env(safe-area-inset-bottom,0px))] pl-5 pr-[max(1.25rem,env(safe-area-inset-right,0px))] sm:pl-6"
						style={{ borderColor: "var(--desk-hairline)" }}
					>
						<div
							className="flex items-start justify-between gap-3 border-b pb-4"
							style={{ borderColor: "var(--desk-hairline)" }}
						>
							<div>
								<p
									className="text-[10px] font-medium uppercase tracking-[0.22em]"
									style={{ color: "var(--desk-accent)" }}
								>
									Notes
								</p>
								<h2 className="mt-1 text-base font-medium tracking-tight">{selectedDateLabel}</h2>
							</div>
							<button
								type="button"
								onClick={() => setNotesOpen(false)}
								aria-label="Close notes"
								className="desk-btn rounded-full p-1.5 opacity-60"
							>
								<XIcon className="h-4 w-4" />
							</button>
						</div>

						<ul className="my-4 flex-1 space-y-2 overflow-y-auto overscroll-contain">
							{selectedNotes.length === 0 ? (
								<li className="py-10 text-center text-xs tracking-wide" style={{ color: "var(--desk-muted)" }}>
									No notes for this day.
								</li>
							) : (
								selectedNotes.map((item, idx) => (
									<li
										key={`${selectedKey}-${idx}`}
										className="flex items-center justify-between gap-3 border-b py-2.5 text-sm"
										style={{ borderColor: "var(--desk-hairline)" }}
									>
										<button
											type="button"
											onClick={() => toggleNote(idx)}
											className="desk-btn flex min-w-0 flex-1 items-center gap-3 text-left"
										>
											<span
												className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors"
												style={{
													borderColor: item.done ? "var(--desk-accent)" : "var(--desk-subtle)",
													backgroundColor: item.done ? "var(--desk-accent)" : "transparent",
													color: "#000",
												}}
											>
												{item.done && <CheckIcon className="h-2.5 w-2.5 stroke-[3]" />}
											</span>
											<span className={cn("truncate", item.done && "line-through opacity-35")}>{item.text}</span>
										</button>
										<button
											type="button"
											onClick={() => removeNote(idx)}
											aria-label="Delete note"
											className="desk-btn shrink-0 p-1 opacity-35"
										>
											<Trash2Icon className="h-3.5 w-3.5" />
										</button>
									</li>
								))
							)}
						</ul>

						<form
							onSubmit={addNote}
							className="flex items-center gap-2 border-t pt-3.5"
							style={{ borderColor: "var(--desk-hairline)" }}
						>
							<input
								type="text"
								value={noteDraft}
								onChange={(e) => setNoteDraft(e.target.value)}
								placeholder="Write a note..."
								enterKeyHint="done"
								className="w-full bg-transparent py-1.5 text-base text-white outline-none placeholder:text-white/30"
							/>
							<button
								type="submit"
								className="desk-btn inline-flex shrink-0 items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-semibold text-black"
								style={{ backgroundColor: "var(--desk-accent)" }}
							>
								<PlusIcon className="h-3.5 w-3.5" />
								Add
							</button>
						</form>
					</aside>
				</div>
			)}

			{/* Subtle glassmorphism toast pill when triple-tap toggles AOD */}
			{aodBanner && (
				<div className="pointer-events-none fixed left-1/2 top-[max(1rem,env(safe-area-inset-top))] z-50 -translate-x-1/2 rounded-full border border-white/[0.16] bg-[#0b0b0f]/92 px-4 py-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-[#d8c39e] backdrop-blur-md shadow-[0_12px_32px_-8px_rgba(0,0,0,0.9)]">
					{aodBanner}
				</div>
			)}

			{/* OLED Screen-Off Blackout capture layer: 1 tap wakes straight back to full brightness */}
			{isBlackout && (
				<button
					type="button"
					data-swipe-ignore="true"
					aria-label="Wake display"
					onClick={(e) => {
						e.stopPropagation()
						wakeNow()
					}}
					className="fixed inset-0 z-50 h-dvh w-screen cursor-pointer bg-black touch-manipulation"
				/>
			)}
		</div>
	)
})
