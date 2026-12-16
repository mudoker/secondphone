import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { type ReactNode, useEffect, useRef } from "react"
import { $router, navigate } from "@/components/router"

function rubberband(overshoot: number, dimension = 120, constant = 0.25): number {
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

/**
 * True 1:1 continuous 2-pane horizontal pager (120fps, zero React re-renders during drag).
 * Pane 0 (0px): StandBy Desk (/desk)
 * Pane 1 (-100vw): Admin Hub (/, /system/:id, /settings, etc.)
 * Supports mid-flight interruption and momentum-projected snapping.
 */
export function SwipePager({ deskPane, adminPane }: SwipePagerProps) {
	const page = useStore($router)
	const isDesk = page?.route === "desk"
	const trackRef = useRef<HTMLDivElement | null>(null)
	const gestureRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startTranslate: number
		lastX: number
		lastTime: number
		velocity: number
		locked: "x" | "y" | null
	} | null>(null)

	// Snap track to active route when route changes programmatically or on resize
	useEffect(() => {
		const track = trackRef.current
		if (!track) return
		const applyTarget = (animate: boolean) => {
			const targetX = isDesk ? 0 : -window.innerWidth
			track.style.transition = animate ? "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)" : "none"
			track.style.transform = `translate3d(${targetX}px, 0, 0)`
		}
		applyTarget(true)
		const onResize = () => applyTarget(false)
		window.addEventListener("resize", onResize)
		return () => window.removeEventListener("resize", onResize)
	}, [isDesk])

	const getLiveTranslateX = (el: HTMLElement): number => {
		const matrix = new DOMMatrix(window.getComputedStyle(el).transform)
		return Number.isFinite(matrix.m41) ? matrix.m41 : isDesk ? 0 : -window.innerWidth
	}

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (gestureRef.current || e.button !== 0) return
		if (isSwipeBlocked(e.target)) return
		const track = trackRef.current
		if (!track) return

		const liveX = getLiveTranslateX(track)
		gestureRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startTranslate: liveX,
			lastX: e.clientX,
			lastTime: performance.now(),
			velocity: 0,
			locked: null,
		}
	}

	const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		const track = trackRef.current
		if (!g || !track || g.pointerId !== e.pointerId) return

		const dx = e.clientX - g.startX
		const dy = e.clientY - g.startY

		if (!g.locked) {
			if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
			if (Math.abs(dx) > Math.abs(dy) * 1.15) {
				g.locked = "x"
				track.style.transition = "none"
			} else {
				g.locked = "y"
				return
			}
		}

		if (g.locked === "x") {
			const now = performance.now()
			const dt = Math.max(1, now - g.lastTime)
			g.velocity = (e.clientX - g.lastX) / dt
			g.lastX = e.clientX
			g.lastTime = now

			const width = window.innerWidth
			let nextX = g.startTranslate + dx
			if (nextX > 0) {
				nextX = rubberband(nextX, width * 0.25)
			} else if (nextX < -width) {
				nextX = -width + rubberband(nextX + width, width * 0.25)
			}
			track.style.transform = `translate3d(${nextX}px, 0, 0)`
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		const track = trackRef.current
		if (!g || !track || g.pointerId !== e.pointerId) return
		gestureRef.current = null

		if (g.locked !== "x") return

		const width = window.innerWidth
		const currentX = getLiveTranslateX(track)
		// Project momentum forward (Apple Fluid Interfaces style)
		const projectedX = currentX + g.velocity * 180
		const wantAdmin = projectedX < -width * 0.45

		track.style.transition = "transform 340ms cubic-bezier(0.22, 1, 0.36, 1)"
		track.style.transform = `translate3d(${wantAdmin ? -width : 0}px, 0, 0)`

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
			<div
				ref={trackRef}
				className="flex h-full w-[200vw] will-change-transform"
				style={{
					transform: `translate3d(${isDesk ? 0 : -100}vw, 0, 0)`,
				}}
			>
				<div className="h-dvh w-screen shrink-0 overflow-hidden">{deskPane}</div>
				<div className="h-dvh w-screen shrink-0 overflow-y-auto overscroll-contain">{adminPane}</div>
			</div>
		</div>
	)
}
