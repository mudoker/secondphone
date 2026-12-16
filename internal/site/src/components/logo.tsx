import { ExpandIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export function Logo({ className }: { className?: string }) {
	return (
		<span
			role="img"
			aria-label="Second Phone"
			className={cn(
				"inline-flex items-center gap-2 font-semibold tracking-tight text-foreground select-none",
				className
			)}
		>
			<span className="flex h-7 w-7 items-center justify-center rounded-lg border border-sky-400/35 bg-gradient-to-br from-sky-400/20 to-emerald-400/15 text-sky-400 shadow-[inset_0_1px_0_rgba(255,255,255,0.2)]">
				<ExpandIcon className="h-4 w-4 stroke-[2.25]" />
			</span>
			<span className="text-sm font-semibold tracking-tight sm:text-base">Second Phone</span>
		</span>
	)
}
