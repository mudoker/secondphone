import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { type ReactNode, useEffect, useRef } from "react"
import { $router, navigate } from "@/components/router"

function rubberband(overshoot: number, dimension = 120, constant = 0.22): number {
	return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot))
}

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

interface SwipePagerProps {
	deskPane: ReactNode
	adminPane: ReactNode
}

// Critically damped luxury spring (2 * sqrt(165) ≈ 25.7): silky glide, zero snap or bounce
const SPRING_STIFFNESS = 165
const SPRING_DAMPING = 26

/**
 * True 1:1 continuous 2-pane horizontal pager with velocity-preserving spring physics.
 * Pane 0 (0px): StandBy Desk (/desk)
 * Pane 1 (-100vw): Admin Hub (/, /system/:id, /settings, etc.)
 * Zero React re-renders during drag or settle; 100% interruptible mid-flight.
 */
export function SwipePager({ deskPane, adminPane }: SwipePagerProps) {
	const page = useStore($router)
	const isDesk = page?.route === "desk"
	const trackRef = useRef<HTMLDivElement | null>(null)

	// Mutable physics state lives outside React so route changes never interrupt motion
	const physRef = useRef({
		x: typeof window !== "undefined" ? (isDesk ? 0 : -window.innerWidth) : 0,
		v: 0,
		targetX: typeof window !== "undefined" ? (isDesk ? 0 : -window.innerWidth) : 0,
		rafId: 0,
		lastFrame: 0,
		initialized: false,
	})

	const gestureRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startTranslate: number
		lastX: number
		lastTime: number
		velocity: number // px/s
		locked: "x" | "y" | null
	} | null>(null)

	const renderTrack = (x: number) => {
		const track = trackRef.current
		if (track) {
			track.style.transform = `translate3d(${x}px, 0, 0)`
		}
	}

	const stopSpring = () => {
		if (physRef.current.rafId) {
			cancelAnimationFrame(physRef.current.rafId)
			physRef.current.rafId = 0
		}
	}

	const startSpring = (targetX: number, initialVelocity?: number) => {
		stopSpring()
		const p = physRef.current
		p.targetX = targetX
		if (initialVelocity !== undefined) {
			// Clamp extreme flick spikes so motion stays smooth and composed
			p.v = Math.max(-2800, Math.min(2800, initialVelocity))
		}
		p.lastFrame = performance.now()

		const step = (now: number) => {
			const dt = Math.min(0.032, Math.max(0.001, (now - p.lastFrame) / 1000))
			p.lastFrame = now

			const displacement = p.x - p.targetX
			const springForce = -SPRING_STIFFNESS * displacement
			const dampingForce = -SPRING_DAMPING * p.v
			const accel = springForce + dampingForce

			p.v += accel * dt
			p.x += p.v * dt

			if (Math.abs(p.x - p.targetX) < 0.35 && Math.abs(p.v) < 8) {
				p.x = p.targetX
				p.v = 0
				p.rafId = 0
				renderTrack(p.x)
				return
			}

			renderTrack(p.x)
			p.rafId = requestAnimationFrame(step)
		}

		p.rafId = requestAnimationFrame(step)
	}

	// Sync track on initial mount, programmatic navigation, or viewport resize
	useEffect(() => {
		const p = physRef.current
		const targetX = isDesk ? 0 : -window.innerWidth

		if (!p.initialized) {
			p.initialized = true
			p.x = targetX
			p.targetX = targetX
			p.v = 0
			renderTrack(targetX)
		} else if (!gestureRef.current && Math.abs(p.targetX - targetX) > 1) {
			startSpring(targetX)
		}

		const onResize = () => {
			stopSpring()
			const nextTarget = isDesk ? 0 : -window.innerWidth
			p.x = nextTarget
			p.targetX = nextTarget
			p.v = 0
			renderTrack(nextTarget)
		}
		window.addEventListener("resize", onResize)
		return () => {
			window.removeEventListener("resize", onResize)
		}
	}, [isDesk])

	// Clean up animation frame on unmount
	useEffect(() => () => stopSpring(), [])

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (gestureRef.current || e.button !== 0) return
		if (isSwipeBlocked(e.target)) return

		// Catch mid-flight spring seamlessly right where it is
		stopSpring()
		const p = physRef.current
		p.v = 0

		gestureRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startTranslate: p.x,
			lastX: e.clientX,
			lastTime: performance.now(),
			velocity: 0,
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
				// Reset startX slightly so there is no 6px jump when locking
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
				const instV = ((e.clientX - g.lastX) / dt) * 1000 // px/s
				g.velocity = g.velocity * 0.45 + instV * 0.55
				g.lastX = e.clientX
				g.lastTime = now
			}

			const width = window.innerWidth
			let nextX = g.startTranslate + (e.clientX - g.startX)
			if (nextX > 0) {
				nextX = rubberband(nextX, width * 0.22)
			} else if (nextX < -width) {
				nextX = -width + rubberband(nextX + width, width * 0.22)
			}
			physRef.current.x = nextX
			renderTrack(nextX)
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		if (!g || g.pointerId !== e.pointerId) return
		gestureRef.current = null

		if (g.locked !== "x") {
			// If we interrupted a spring on pointerDown without dragging horizontally, finish settling
			const targetX = isDesk ? 0 : -window.innerWidth
			if (Math.abs(physRef.current.x - targetX) > 1) {
				startSpring(targetX, 0)
			}
			return
		}

		const width = window.innerWidth
		const currentX = physRef.current.x
		// If finger rested for >90ms before lifting, treat release velocity as 0
		const releaseVelocity = performance.now() - g.lastTime > 90 ? 0 : g.velocity

		// Project momentum gently (iOS UIScrollView feel)
		const projectedX = currentX + releaseVelocity * 0.22
		const wantAdmin = projectedX < -width * 0.45
		const targetX = wantAdmin ? -width : 0

		// Start velocity-preserving spring BEFORE calling navigate() so React re-render never hitches
		startSpring(targetX, releaseVelocity)

		if (wantAdmin && isDesk) {
			navigate(getPagePath($router, "home"))
		} else if (!wantAdmin && !isDesk) {
			navigate(getPagePath($router, "desk"))
		}
	}

	return (
		<div
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			className="h-dvh w-screen overflow-hidden"
			style={{ touchAction: "pan-y" }}
		>
			<div ref={trackRef} className="flex h-full w-[200vw] will-change-transform">
				<div className="h-dvh w-screen shrink-0 overflow-hidden">{deskPane}</div>
				<div className="h-dvh w-screen shrink-0 overflow-x-hidden overflow-y-auto overscroll-contain">{adminPane}</div>
			</div>
		</div>
	)
}
