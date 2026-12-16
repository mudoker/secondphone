import { t } from "@lingui/core/macro"
import { XIcon } from "lucide-react"
import type { ReactNode, Ref } from "react"
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

export function FullscreenContentDialog({
	open,
	onOpenChange,
	title,
	children,
	toolbar,
	scrollRef,
	contentClassName,
}: {
	open: boolean
	onOpenChange: (open: boolean) => void
	title: string
	children: ReactNode
	toolbar?: ReactNode
	scrollRef?: Ref<HTMLDivElement>
	contentClassName?: string
}) {
	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent
				aria-describedby={undefined}
				showCloseButton={false}
				className="w-screen h-dvh max-w-none p-0 bg-gh-dark border-0 text-white rounded-none"
			>
				<DialogTitle className="sr-only">{title}</DialogTitle>
				<div
					ref={scrollRef}
					className="absolute inset-x-0 bottom-0 top-[calc(max(0.75rem,env(safe-area-inset-top))+3rem)] overflow-auto pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))]"
				>
					<div className={cn("min-h-full w-full p-3 leading-relaxed rounded-md bg-gh-dark text-sm", contentClassName)}>
						{children}
					</div>
				</div>
				<div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(1rem,env(safe-area-inset-right))] z-50 flex items-center gap-1.5">
					{toolbar}
					<DialogClose
						type="button"
						aria-label={t`Dismiss`}
						className="inline-flex size-10 items-center justify-center rounded-full border border-white/15 bg-white/10 text-white cursor-pointer select-none touch-manipulation transition-[transform,background-color] duration-150 active:scale-90 active:bg-white/25"
					>
						<XIcon className="size-4" />
					</DialogClose>
				</div>
			</DialogContent>
		</Dialog>
	)
}
