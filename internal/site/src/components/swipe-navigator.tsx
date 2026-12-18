import { useStore } from "@nanostores/react"
import { ClockIcon } from "lucide-react"
import { type ReactNode, startTransition, useCallback, useEffect, useLayoutEffect, useRef } from "react"
import { $appForeground } from "@/lib/foreground"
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

// Critically damped luxury spring (2 * sqrt(185) ≈ 27.2): crisp, silky, zero bounce or stutter
const SPRING_STIFFNESS = 185
const SPRING_DAMPING = 28

function wrapIndex(i: number, n: number): number {
	return ((i % n) + n) % n
}

/**
 * Infinite circular horizontal swipe carousel with velocity-preserving spring physics.
 * Uses modular slide positioning (zero duplicate DOM mounts, zero wrap seam) and
 * concurrent React startTransition commits so rapid consecutive flicks never stutter.
 */
export function SwipePager({ slides, activeIndex, onIndexChange, clockIndex = 0 }: SwipePagerProps) {
	const count = slides.length
	const slideRefs = useRef<(HTMLDivElement | null)[]>([])

	// Continuous slide-unit coordinate (unbounded float: e.g. 8 -> 9 wraps seamlessly to 0)
	const physRef = useRef({
		pos: activeIndex,
		v: 0, // slides/s
		targetPos: activeIndex,
		rafId: 0,
		lastFrame: 0,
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
			const width = window.innerWidth || 1
			for (let i = 0; i < count; i++) {
				const el = slideRefs.current[i]
				if (!el) continue
				let rel = wrapIndex(i - pos, count)
				if (rel > count / 2) rel -= count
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

	const stopSpring = useCallback(() => {
		if (physRef.current.rafId) {
			cancelAnimationFrame(physRef.current.rafId)
			physRef.current.rafId = 0
		}
	}, [])

	const startSpring = useCallback(
		(targetPos: number, initialVelocitySlides?: number) => {
			stopSpring()
			const p = physRef.current
			p.targetPos = targetPos
			if (initialVelocitySlides !== undefined) {
				p.v = Math.max(-5.5, Math.min(5.5, initialVelocitySlides))
			}
			p.lastFrame = performance.now()

			const step = (now: number) => {
				const dt = Math.min(0.032, Math.max(0.001, (now - p.lastFrame) / 1000))
				p.lastFrame = now

				const displacement = p.pos - p.targetPos
				const accel = -SPRING_STIFFNESS * displacement - SPRING_DAMPING * p.v
				p.v += accel * dt
				p.pos += p.v * dt

				if (Math.abs(p.pos - p.targetPos) < 0.0015 && Math.abs(p.v) < 0.02) {
					const canonical = wrapIndex(Math.round(p.targetPos), count)
					p.pos = canonical
					p.targetPos = canonical
					p.v = 0
					p.rafId = 0
					renderSlides(p.pos, false)
					return
				}

				renderSlides(p.pos, true)
				p.rafId = requestAnimationFrame(step)
			}

			p.rafId = requestAnimationFrame(step)
		},
		[count, renderSlides, stopSpring]
	)

	// Sync on mount (synchronously before paint), programmatic route change (e.g. Clock FAB), or resize
	useLayoutEffect(() => {
		const p = physRef.current
		if (!p.initialized) {
			p.initialized = true
			p.pos = activeIndex
			p.targetPos = activeIndex
			p.v = 0
			renderSlides(activeIndex, false)
		} else if (!gestureRef.current && wrapIndex(Math.round(p.targetPos), count) !== activeIndex) {
			// Take shortest circular path to activeIndex
			let delta = wrapIndex(activeIndex - p.pos, count)
			if (delta > count / 2) delta -= count
			startSpring(p.pos + delta)
		}

		const onResize = () => {
			renderSlides(physRef.current.pos, false)
		}
		window.addEventListener("resize", onResize)
		return () => window.removeEventListener("resize", onResize)
	}, [activeIndex, count, renderSlides, startSpring])

	useEffect(() => () => stopSpring(), [stopSpring])

	// Foreground-only: never keep an animation frame loop alive while the app is backgrounded
	const foreground = useStore($appForeground)
	useEffect(() => {
		if (foreground) return
		stopSpring()
		gestureRef.current = null
		const p = physRef.current
		const rest = wrapIndex(Math.round(p.targetPos), count)
		p.pos = rest
		p.targetPos = rest
		p.v = 0
		renderSlides(rest, false)
	}, [foreground, count, renderSlides, stopSpring])

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (gestureRef.current || e.button !== 0) return
		if (isSwipeBlocked(e.target)) return

		// Catch mid-flight spring seamlessly without losing the slide we were heading toward
		const wasSpringing = physRef.current.rafId !== 0
		stopSpring()
		const p = physRef.current
		p.v = 0

		const now = performance.now()
		gestureRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startPos: p.pos,
			baseIndex: wasSpringing ? Math.round(p.targetPos) : Math.round(p.pos),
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

			const width = window.innerWidth || 1
			// Clamp single-gesture travel to ±1.15 slides so fast drags stay composed
			const deltaSlides = Math.max(-1.15, Math.min(1.15, -(e.clientX - g.startX) / width))
			const nextPos = g.startPos + deltaSlides
			physRef.current.pos = nextPos
			renderSlides(nextPos, true)
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		if (!g || g.pointerId !== e.pointerId) return
		gestureRef.current = null

		if (g.locked !== "x") {
			const nearest = Math.round(physRef.current.pos)
			if (Math.abs(physRef.current.pos - nearest) > 0.002) {
				startSpring(nearest, 0)
			}
			return
		}

		const width = window.innerWidth || 1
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
		startSpring(targetPos, velocitySlides)

		// Commit route immediately inside startTransition so the next neighbor pre-mounts
		// before a rapid second flick arrives without ever blocking the 120fps spring frame
		if (nextIdx !== activeIndex) {
			startTransition(() => {
				onIndexChange(nextIdx)
			})
		}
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
