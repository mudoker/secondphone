import { ExpandIcon } from "lucide-react"
import { cn } from "@/lib/utils"

export function Logo({ className }: { className?: string }) {
	return (
		<span
			role="img"
			aria-label="Second Phone"
			className={cn(
				"inline-flex items-center gap-2 whitespace-nowrap font-medium tracking-tight text-foreground select-none",
				className
			)}
		>
			<span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-secondary/70 text-foreground shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
				<ExpandIcon className="h-3.5 w-3.5 stroke-[1.85]" />
			</span>
			<span className="text-sm font-medium tracking-tight sm:text-base">Second Phone</span>
		</span>
	)
}
