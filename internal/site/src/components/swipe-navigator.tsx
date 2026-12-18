import { useStore } from "@nanostores/react"
import { ClockIcon } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef } from "react"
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

// Critically damped luxury spring (2 * sqrt(165) ≈ 25.7): silky glide, zero snap or bounce
const SPRING_STIFFNESS = 165
const SPRING_DAMPING = 26

function wrapIndex(i: number, n: number): number {
	return ((i % n) + n) % n
}

/**
 * Infinite circular horizontal swipe carousel with velocity-preserving spring physics.
 * Uses modular slide positioning (zero duplicate DOM mounts, zero wrap seam).
 * Renders a glassmorphism Clock FAB on all non-clock slides.
 */
export function SwipePager({ slides, activeIndex, onIndexChange, clockIndex = 0 }: SwipePagerProps) {
	const count = slides.length
	const slideRefs = useRef<(HTMLDivElement | null)[]>([])

	// Continuous slide-unit coordinate (unbounded float: e.g. 5 -> 6 wraps seamlessly to 0)
	const physRef = useRef({
		pos: activeIndex,
		v: 0, // slides/s
		targetPos: activeIndex,
		rafId: 0,
		lastFrame: 0,
		initialized: false,
		pendingIndex: null as number | null,
	})

	const gestureRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startPos: number
		baseIndex: number
		lastX: number
		lastTime: number
		velocityPx: number // px/s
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
				if (Math.abs(rel) <= 1.02) {
					el.style.visibility = "visible"
					el.style.pointerEvents = Math.abs(rel) < 0.05 ? "auto" : "none"
					el.style.willChange = moving ? "transform" : "auto"
					el.style.transform = `translate3d(${rel * width}px, 0, 0)`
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
				p.v = Math.max(-4.5, Math.min(4.5, initialVelocitySlides))
			}
			p.lastFrame = performance.now()

			const step = (now: number) => {
				const dt = Math.min(0.032, Math.max(0.001, (now - p.lastFrame) / 1000))
				p.lastFrame = now

				const displacement = p.pos - p.targetPos
				const accel = -SPRING_STIFFNESS * displacement - SPRING_DAMPING * p.v
				p.v += accel * dt
				p.pos += p.v * dt

				if (Math.abs(p.pos - p.targetPos) < 0.001 && Math.abs(p.v) < 0.015) {
					// Normalize to canonical [0, count) at rest
					const canonical = wrapIndex(Math.round(p.targetPos), count)
					p.pos = canonical
					p.targetPos = canonical
					p.v = 0
					p.rafId = 0
					renderSlides(p.pos, false)
					if (p.pendingIndex !== null) {
						const commitIdx = p.pendingIndex
						p.pendingIndex = null
						onIndexChange(commitIdx)
					}
					return
				}

				renderSlides(p.pos)
				p.rafId = requestAnimationFrame(step)
			}

			p.rafId = requestAnimationFrame(step)
		},
		[count, renderSlides, stopSpring]
	)

	// Sync on mount (synchronously before paint), programmatic route change, or resize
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
			renderSlides(physRef.current.pos)
		}
		window.addEventListener("resize", onResize)
		return () => window.removeEventListener("resize", onResize)
	}, [activeIndex, count, renderSlides, startSpring])

	useEffect(() => () => stopSpring(), [stopSpring])

	// Foreground-only: never keep an animation frame loop alive while the app is backgrounded.
	// Snap straight to the resting slide (no catch-up animation when the user returns).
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
		if (p.pendingIndex !== null) {
			const commitIdx = p.pendingIndex
			p.pendingIndex = null
			onIndexChange(commitIdx)
		}
	}, [foreground, count, renderSlides, stopSpring, onIndexChange])

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (gestureRef.current || e.button !== 0) return
		if (isSwipeBlocked(e.target)) return

		stopSpring()
		const p = physRef.current
		p.v = 0

		gestureRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startPos: p.pos,
			baseIndex: Math.round(p.pos),
			lastX: e.clientX,
			lastTime: performance.now(),
			velocityPx: 0,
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
				g.lastX = e.clientX
				g.lastTime = performance.now()
			} else {
				g.locked = "y"
				return
			}
		}

		if (g.locked === "x") {
			const now = performance.now()
			const dt = now - g.lastTime
			if (dt >= 4) {
				const instV = ((e.clientX - g.lastX) / dt) * 1000
				g.velocityPx = g.velocityPx * 0.45 + instV * 0.55
				g.lastX = e.clientX
				g.lastTime = now
			}

			const width = window.innerWidth || 1
			const nextPos = g.startPos - (e.clientX - g.startX) / width
			physRef.current.pos = nextPos
			renderSlides(nextPos)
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
		const releaseVelocityPx = performance.now() - g.lastTime > 90 ? 0 : g.velocityPx
		const velocitySlides = -releaseVelocityPx / width

		// Project momentum and clamp to at most ±1 slide per gesture for composed navigation
		const projected = physRef.current.pos + velocitySlides * 0.24
		let targetPos = Math.round(projected)
		if (targetPos > g.baseIndex + 1) targetPos = g.baseIndex + 1
		if (targetPos < g.baseIndex - 1) targetPos = g.baseIndex - 1

		const nextIdx = wrapIndex(targetPos, count)
		physRef.current.pendingIndex = nextIdx !== activeIndex ? nextIdx : null
		startSpring(targetPos, velocitySlides)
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
					style={{ contain: "layout paint" }}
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
