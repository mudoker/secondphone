import { useStore } from "@nanostores/react"
import { ClockIcon } from "lucide-react"
import { type ReactNode, startTransition, useCallback, useEffect, useLayoutEffect, useRef } from "react"
import { $appForeground } from "@/lib/foreground"
import { $isSwiping } from "@/lib/stores"
import { cn } from "@/lib/utils"

function isSwipeBlocked(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false
	if (target.closest("input, textarea, select, [data-swipe-ignore='true'], [role='slider'], [role='dialog']")) {
		return true
	}
	let el: HTMLElement | null = target
	while (el && el !== document.body) {
		if (el.scrollWidth > el.clientWidth + 4) {
			const style = window.getComputedStyle(el)
			if (style.overflowX === "auto" || style.overflowX === "scroll") {
				return true
			}
		}
		el = el.parentElement
	}
	return false
}

export interface SwipeSlide {
	id: string
	content: ReactNode
}

interface SwipePagerProps {
	slides: SwipeSlide[]
	activeIndex: number
	onIndexChange: (index: number) => void
	clockIndex?: number
}

// Critically damped luxury spring (2 * sqrt(280) ≈ 33.47): crisp velvet tail down to sub-pixel rest, zero bounce
const SPRING_STIFFNESS = 280
const SPRING_DAMPING = 33.5
const SPRING_MAX_DURATION_MS = 650
const SPRING_KEYFRAMES = 48

interface SpringSample {
	pos: number
	v: number
}

interface ActiveFlight {
	startTime: number
	duration: number
	samples: SpringSample[]
	targetPos: number
	anims: Animation[]
	onSettled?: () => void
	cancelled: boolean
}

function wrapIndex(i: number, n: number): number {
	return ((i % n) + n) % n
}

function relativeOffset(slideIndex: number, pos: number, count: number): number {
	let rel = wrapIndex(slideIndex - pos, count)
	if (rel > count / 2) rel -= count
	return rel
}

/**
 * Sample a critically damped spring into evenly spaced keyframes so the browser
 * can run the release glide off the main thread on the GPU compositor via WAAPI.
 */
function sampleSpringCurve(
	fromPos: number,
	targetPos: number,
	initialVelocitySlides: number
): { samples: SpringSample[]; durationMs: number } {
	let pos = fromPos
	let v = Math.max(-5.5, Math.min(5.5, initialVelocitySlides))
	const stepDt = 1 / 120
	const raw: SpringSample[] = [{ pos, v }]
	let elapsed = 0
	const maxSec = SPRING_MAX_DURATION_MS / 1000

	while (elapsed < maxSec) {
		const accel = -SPRING_STIFFNESS * (pos - targetPos) - SPRING_DAMPING * v
		v += accel * stepDt
		pos += v * stepDt
		elapsed += stepDt
		raw.push({ pos, v })
		if (Math.abs(pos - targetPos) < 0.00025 && Math.abs(v) < 0.005) {
			break
		}
	}

	// Smoothly absorb any tiny residual error across the final samples instead of snapping on frame N
	const residual = targetPos - raw[raw.length - 1].pos
	if (Math.abs(residual) > 0) {
		const tail = Math.min(4, raw.length)
		for (let i = 0; i < tail; i++) {
			const weight = (i + 1) / tail
			const idx = raw.length - tail + i
			raw[idx] = { pos: raw[idx].pos + residual * weight, v: raw[idx].v * (1 - weight) }
		}
	}
	raw[raw.length - 1] = { pos: targetPos, v: 0 }

	const durationMs = Math.max(90, Math.min(SPRING_MAX_DURATION_MS, Math.round(elapsed * 1000)))
	if (raw.length <= 2) {
		return { samples: [raw[0], raw[raw.length - 1]], durationMs }
	}

	const samples: SpringSample[] = []
	for (let i = 0; i < SPRING_KEYFRAMES; i++) {
		const idx = Math.round((i / (SPRING_KEYFRAMES - 1)) * (raw.length - 1))
		samples.push(raw[idx])
	}
	return { samples, durationMs }
}

/**
 * Infinite circular horizontal swipe carousel powered by GPU-composited WAAPI springs.
 * - VSync-aligned rAF coalescing + cached viewport width during finger drag.
 * - Off-main-thread Web Animations API glide on release (120Hz capable on ProMotion/high-refresh displays).
 * - Pauses heavy live Recharts SVG re-renders via $isSwiping until the glide settles.
 */
export function SwipePager({ slides, activeIndex, onIndexChange, clockIndex = 0 }: SwipePagerProps) {
	const count = slides.length
	const slideRefs = useRef<(HTMLDivElement | null)[]>([])
	const widthRef = useRef(typeof window !== "undefined" ? window.innerWidth || 1 : 1)
	const dragRafRef = useRef(0)
	const pendingPosRef = useRef<number | null>(null)
	const flightRef = useRef<ActiveFlight | null>(null)

	// Continuous slide-unit coordinate (unbounded float: e.g. 8 -> 9 wraps seamlessly to 0)
	const physRef = useRef({
		pos: activeIndex,
		targetPos: activeIndex,
		initialized: false,
	})

	const gestureRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startPos: number
		baseIndex: number
		samples: { x: number; t: number }[]
		locked: "x" | "y" | null
	} | null>(null)

	const renderSlides = useCallback(
		(pos: number, moving = true) => {
			const width = widthRef.current || 1
			for (let i = 0; i < count; i++) {
				const el = slideRefs.current[i]
				if (!el) continue
				const rel = relativeOffset(i, pos, count)
				if (Math.abs(rel) <= 1.05) {
					el.style.visibility = "visible"
					el.style.pointerEvents = !moving && Math.abs(rel) < 0.05 ? "auto" : "none"
					el.style.willChange = moving ? "transform" : "auto"
					el.style.transform = `translate3d(${(rel * width).toFixed(2)}px, 0, 0)`
				} else {
					el.style.visibility = "hidden"
					el.style.pointerEvents = "none"
					el.style.willChange = "auto"
				}
			}
		},
		[count]
	)

	const cancelDragRaf = useCallback(() => {
		if (dragRafRef.current) {
			cancelAnimationFrame(dragRafRef.current)
			dragRafRef.current = 0
		}
		pendingPosRef.current = null
	}, [])

	const sampleFlightState = useCallback((flight: ActiveFlight): SpringSample => {
		const t = Math.max(0, Math.min(1, (performance.now() - flight.startTime) / Math.max(1, flight.duration)))
		const f = t * (flight.samples.length - 1)
		const lo = Math.floor(f)
		const hi = Math.min(flight.samples.length - 1, lo + 1)
		const frac = f - lo
		return {
			pos: flight.samples[lo].pos + (flight.samples[hi].pos - flight.samples[lo].pos) * frac,
			v: flight.samples[lo].v + (flight.samples[hi].v - flight.samples[lo].v) * frac,
		}
	}, [])

	const cancelFlight = useCallback(
		(flushRoute = false): SpringSample | null => {
			const flight = flightRef.current
			if (!flight) return null
			flightRef.current = null
			flight.cancelled = true
			const sampled = sampleFlightState(flight)
			// Write the current inline transform BEFORE cancelling WAAPI so WebKit never flashes the pre-flight frame
			renderSlides(sampled.pos, true)
			for (const anim of flight.anims) {
				try {
					anim.cancel()
				} catch {
					// ignore already-finished animations
				}
			}
			physRef.current.pos = sampled.pos
			if (flushRoute && flight.onSettled) {
				flight.onSettled()
			}
			return sampled
		},
		[renderSlides, sampleFlightState]
	)

	const startSpring = useCallback(
		(targetPos: number, initialVelocitySlides = 0, onSettled?: () => void) => {
			cancelDragRaf()
			cancelFlight(false)

			const fromPos = physRef.current.pos
			const p = physRef.current
			p.targetPos = targetPos

			const reducedMotion =
				typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches

			if (reducedMotion || Math.abs(targetPos - fromPos) < 0.002) {
				const canonical = wrapIndex(Math.round(targetPos), count)
				p.pos = canonical
				p.targetPos = canonical
				renderSlides(canonical, false)
				$isSwiping.set(false)
				onSettled?.()
				return
			}

			const { samples, durationMs } = sampleSpringCurve(fromPos, targetPos, initialVelocitySlides)
			const width = widthRef.current || 1
			const anims: Animation[] = []
			const flight: ActiveFlight = {
				startTime: performance.now(),
				duration: durationMs,
				samples,
				targetPos,
				anims,
				onSettled,
				cancelled: false,
			}

			$isSwiping.set(true)

			for (let i = 0; i < count; i++) {
				const el = slideRefs.current[i]
				if (!el) continue
				const relStart = relativeOffset(i, fromPos, count)
				const relEnd = relativeOffset(i, targetPos, count)
				if (Math.abs(relStart) <= 1.15 || Math.abs(relEnd) <= 1.15) {
					el.style.visibility = "visible"
					el.style.pointerEvents = "none"
					el.style.willChange = "transform"

					// Keep modular wrap continuous across the entire glide
					const keyframes: Keyframe[] = samples.map((s, idx) => {
						const rel = idx === 0 ? relStart : relStart + (s.pos - fromPos) * -1
						return { transform: `translate3d(${(rel * width).toFixed(2)}px, 0, 0)` }
					})
					const anim = el.animate(keyframes, {
						duration: durationMs,
						easing: "linear",
						fill: "forwards",
					})
					anims.push(anim)
				} else {
					el.style.visibility = "hidden"
					el.style.pointerEvents = "none"
					el.style.willChange = "auto"
				}
			}

			flightRef.current = flight

			const leadAnim = anims[0]
			if (!leadAnim) {
				const canonical = wrapIndex(Math.round(targetPos), count)
				p.pos = canonical
				p.targetPos = canonical
				flightRef.current = null
				renderSlides(canonical, false)
				$isSwiping.set(false)
				onSettled?.()
				return
			}

			leadAnim.finished
				.then(() => {
					if (flight.cancelled || flightRef.current !== flight) return
					flightRef.current = null
					const canonical = wrapIndex(Math.round(targetPos), count)
					p.pos = canonical
					p.targetPos = canonical
					// Commit the settled inline transform BEFORE cancelling WAAPI to prevent a WebKit snap-back flash
					renderSlides(canonical, false)
					for (const anim of flight.anims) {
						try {
							anim.cancel()
						} catch {}
					}
					$isSwiping.set(false)
					onSettled?.()
				})
				.catch(() => {
					// Cancelled mid-flight by a new pointerdown or unmount
				})
		},
		[count, cancelDragRaf, cancelFlight, renderSlides]
	)

	// Sync on mount (synchronously before paint), programmatic route change (e.g. Clock FAB), or resize
	useLayoutEffect(() => {
		widthRef.current = window.innerWidth || 1
		const p = physRef.current
		if (!p.initialized) {
			p.initialized = true
			p.pos = activeIndex
			p.targetPos = activeIndex
			renderSlides(activeIndex, false)
		} else if (!gestureRef.current && !flightRef.current && wrapIndex(Math.round(p.targetPos), count) !== activeIndex) {
			// Take shortest circular path to activeIndex
			let delta = wrapIndex(activeIndex - p.pos, count)
			if (delta > count / 2) delta -= count
			startSpring(p.pos + delta)
		}

		const onResize = () => {
			widthRef.current = window.innerWidth || 1
			if (!flightRef.current) {
				renderSlides(physRef.current.pos, false)
			}
		}
		window.addEventListener("resize", onResize)
		return () => window.removeEventListener("resize", onResize)
	}, [activeIndex, count, renderSlides, startSpring])

	useEffect(() => {
		return () => {
			cancelDragRaf()
			cancelFlight(false)
			$isSwiping.set(false)
		}
	}, [cancelDragRaf, cancelFlight])

	// Foreground-only: never keep a swipe animation alive while the app is backgrounded
	const foreground = useStore($appForeground)
	useEffect(() => {
		if (foreground) return
		cancelDragRaf()
		cancelFlight(false)
		gestureRef.current = null
		const p = physRef.current
		const rest = wrapIndex(Math.round(p.targetPos), count)
		p.pos = rest
		p.targetPos = rest
		renderSlides(rest, false)
		$isSwiping.set(false)
	}, [foreground, count, renderSlides, cancelDragRaf, cancelFlight])

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (gestureRef.current || e.button !== 0) return
		if (isSwipeBlocked(e.target)) return

		cancelDragRaf()
		const wasInFlight = flightRef.current !== null
		const prevTarget = physRef.current.targetPos
		const caught = cancelFlight(true)
		if (caught) {
			renderSlides(caught.pos, true)
		}

		const now = performance.now()
		gestureRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startPos: physRef.current.pos,
			baseIndex: wasInFlight ? Math.round(prevTarget) : Math.round(physRef.current.pos),
			samples: [{ x: e.clientX, t: now }],
			locked: null,
		}
	}

	const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		if (!g || g.pointerId !== e.pointerId) return

		const dx = e.clientX - g.startX
		const dy = e.clientY - g.startY

		if (!g.locked) {
			if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
			if (Math.abs(dx) > Math.abs(dy) * 1.1) {
				g.locked = "x"
				g.startX = e.clientX
				g.samples = [{ x: e.clientX, t: performance.now() }]
				$isSwiping.set(true)
			} else {
				g.locked = "y"
				return
			}
		}

		if (g.locked === "x") {
			const now = performance.now()
			g.samples.push({ x: e.clientX, t: now })
			// Keep only recent 90ms window for clean, jitter-free flick velocity
			while (g.samples.length > 2 && now - g.samples[0].t > 90) {
				g.samples.shift()
			}

			const width = widthRef.current || 1
			// Clamp single-gesture travel to ±1.15 slides so fast drags stay composed
			const deltaSlides = Math.max(-1.15, Math.min(1.15, -(e.clientX - g.startX) / width))
			const nextPos = g.startPos + deltaSlides
			physRef.current.pos = nextPos
			pendingPosRef.current = nextPos

			if (!dragRafRef.current) {
				dragRafRef.current = requestAnimationFrame(() => {
					dragRafRef.current = 0
					if (pendingPosRef.current !== null) {
						renderSlides(pendingPosRef.current, true)
						pendingPosRef.current = null
					}
				})
			}
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		if (!g || g.pointerId !== e.pointerId) return
		gestureRef.current = null
		cancelDragRaf()

		if (g.locked !== "x") {
			const nearest = Math.round(physRef.current.pos)
			if (Math.abs(physRef.current.pos - nearest) > 0.002) {
				startSpring(nearest, 0)
			} else {
				$isSwiping.set(false)
			}
			return
		}

		const width = widthRef.current || 1
		const now = performance.now()
		const first = g.samples[0]
		const last = g.samples[g.samples.length - 1]
		const dtMs = last.t - first.t
		const releaseVelocityPx = now - last.t > 85 || dtMs < 8 ? 0 : ((last.x - first.x) / dtMs) * 1000
		const velocitySlides = -releaseVelocityPx / width

		// Project momentum and clamp to ±1 slide from baseIndex so rapid flicks step cleanly one by one
		const projected = physRef.current.pos + velocitySlides * 0.22
		let targetPos = Math.round(projected)
		if (targetPos > g.baseIndex + 1) targetPos = g.baseIndex + 1
		if (targetPos < g.baseIndex - 1) targetPos = g.baseIndex - 1

		const nextIdx = wrapIndex(targetPos, count)
		const commitRoute =
			nextIdx !== activeIndex
				? () => {
						startTransition(() => {
							onIndexChange(nextIdx)
						})
					}
				: undefined

		startSpring(targetPos, velocitySlides, commitRoute)
	}

	const isClock = activeIndex === clockIndex

	return (
		<div
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			className="relative h-dvh w-screen overflow-hidden bg-background"
			style={{ touchAction: "pan-y" }}
		>
			{slides.map((slide, idx) => (
				<div
					key={slide.id}
					ref={(el) => {
						slideRefs.current[idx] = el
					}}
					className="absolute inset-0 isolate h-dvh w-screen overflow-hidden bg-background"
					style={{ contain: "layout paint", backfaceVisibility: "hidden" }}
				>
					{slide.content}
				</div>
			))}

			{/* Glassmorphism Clock FAB on all non-clock pages */}
			<button
				type="button"
				onClick={() => onIndexChange(clockIndex)}
				aria-label="Back to Clock"
				data-swipe-ignore="true"
				className={cn(
					"fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40",
					"flex size-12 items-center justify-center rounded-full",
					"border border-white/[0.18] bg-white/[0.08] text-[#f5f4f0] backdrop-blur-2xl",
					"shadow-[0_12px_32px_-6px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.22)]",
					"cursor-pointer select-none touch-manipulation transition-[transform,opacity,background-color] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)]",
					"active:scale-90 active:bg-white/[0.16]",
					isClock ? "pointer-events-none scale-75 opacity-0" : "scale-100 opacity-100"
				)}
			>
				<ClockIcon className="size-5 stroke-[1.75]" />
			</button>
		</div>
	)
}
