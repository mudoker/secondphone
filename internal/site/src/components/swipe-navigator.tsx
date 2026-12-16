import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { ArrowLeftIcon, ArrowRightIcon } from "lucide-react"
import { type ReactNode, useRef, useState } from "react"
import { $router, navigate } from "@/components/router"

function rubberband(distance: number, max = 96, constant = 0.45): number {
	return (distance * max * constant) / (max + constant * Math.abs(distance))
}

function isInteractiveOrScrollable(target: EventTarget | null): boolean {
	if (!(target instanceof HTMLElement)) return false
	if (target.closest("input, textarea, select, [data-swipe-ignore='true'], [role='slider'], [role='dialog']")) {
		return true
	}
	// Don't hijack horizontal scrolling containers (e.g. wide tables or charts)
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

/**
 * Fluid horizontal swipe navigation between StandBy Desk (/desk) and Admin (/).
 * - On /desk: swipe left -> Admin (/)
 * - On Admin views: swipe right -> StandBy Desk (/desk)
 */
export function SwipeNavigator({ children }: { children: ReactNode }) {
	const page = useStore($router)
	const isDesk = page?.route === "desk"
	const [dragX, setDragX] = useState(0)

	const gestureRef = useRef<{
		pointerId: number
		startX: number
		startY: number
		startTime: number
		locked: "x" | "y" | null
	} | null>(null)

	const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
		if (gestureRef.current || e.button !== 0) return
		if (isInteractiveOrScrollable(e.target)) return
		gestureRef.current = {
			pointerId: e.pointerId,
			startX: e.clientX,
			startY: e.clientY,
			startTime: performance.now(),
			locked: null,
		}
	}

	const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		if (!g || g.pointerId !== e.pointerId) return
		const dx = e.clientX - g.startX
		const dy = e.clientY - g.startY

		if (!g.locked) {
			if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return
			if (Math.abs(dx) > Math.abs(dy) * 1.2) {
				// Only lock in the valid navigation direction for the current view
				if ((isDesk && dx < 0) || (!isDesk && dx > 0)) {
					g.locked = "x"
				} else {
					g.locked = "y"
					return
				}
			} else {
				g.locked = "y"
				return
			}
		}

		if (g.locked === "x") {
			// Ensure direction stays valid
			if ((isDesk && dx < 0) || (!isDesk && dx > 0)) {
				setDragX(rubberband(dx))
			} else {
				setDragX(0)
			}
		}
	}

	const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
		const g = gestureRef.current
		if (!g || g.pointerId !== e.pointerId) return
		gestureRef.current = null

		if (g.locked === "x") {
			const dx = e.clientX - g.startX
			const elapsed = Math.max(1, performance.now() - g.startTime)
			const velocity = Math.abs(dx) / elapsed
			const triggered = Math.abs(dx) >= 64 || velocity > 0.35

			if (triggered) {
				if (isDesk && dx < 0) {
					navigate(getPagePath($router, "home"))
				} else if (!isDesk && dx > 0) {
					navigate(getPagePath($router, "desk"))
				}
			}
		}
		setDragX(0)
	}

	const progress = Math.min(1, Math.abs(dragX) / 48)
	const showIndicator = Math.abs(dragX) > 6

	return (
		<div
			onPointerDown={onPointerDown}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			className="relative min-h-dvh w-full"
			style={{ touchAction: "pan-y" }}
		>
			<div
				style={{
					transform: dragX ? `translate3d(${dragX * 0.35}px, 0, 0)` : undefined,
					transition: dragX ? "none" : "transform 220ms cubic-bezier(0.23, 1, 0.32, 1)",
				}}
			>
				{children}
			</div>

			{/* Subtle monochrome edge pill showing where the swipe is going */}
			{showIndicator && (
				<div
					className="pointer-events-none fixed top-1/2 z-50 -translate-y-1/2"
					style={{
						right: isDesk ? "14px" : undefined,
						left: !isDesk ? "14px" : undefined,
						opacity: progress,
						transform: `translate3d(${isDesk ? (1 - progress) * 12 : -(1 - progress) * 12}px, -50%, 0) scale(${0.92 + progress * 0.08})`,
					}}
				>
					<div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/85 px-3 py-1.5 text-[11px] font-medium uppercase tracking-[0.16em] text-[#f5f4f0] shadow-xl backdrop-blur-md">
						{!isDesk && <ArrowLeftIcon className="h-3.5 w-3.5" />}
						<span>{isDesk ? "Admin" : "Desk"}</span>
						{isDesk && <ArrowRightIcon className="h-3.5 w-3.5" />}
					</div>
				</div>
			)}
		</div>
	)
}
