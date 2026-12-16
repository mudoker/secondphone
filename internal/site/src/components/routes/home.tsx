import { useLingui } from "@lingui/react/macro"
import { useStore } from "@nanostores/react"
import { getPagePath } from "@nanostores/router"
import { ClockIcon, CpuIcon, MemoryStickIcon, ServerIcon, ShieldCheckIcon } from "lucide-react"
import { memo, Suspense, useEffect, useMemo } from "react"
import { FooterRepoLink } from "@/components/footer-repo-link"
import { $router, Link } from "@/components/router"
import SystemsTable from "@/components/systems-table/systems-table"
import { buttonVariants } from "@/components/ui/button"
import { $alerts, $systems } from "@/lib/stores"
import { cn } from "@/lib/utils"

const CommandBanner = memo(() => {
	const systems = useStore($systems)
	const alerts = useStore($alerts)

	const stats = useMemo(() => {
		const up = systems.filter((s) => s.status === "up")
		const avgCpu = up.length ? Math.round(up.reduce((acc, s) => acc + (s.info?.cpu ?? 0), 0) / up.length) : 0
		const avgRam = up.length ? Math.round(up.reduce((acc, s) => acc + (s.info?.mp ?? 0), 0) / up.length) : 0
		let activeAlerts = 0
		for (const sysAlerts of Object.values(alerts)) {
			for (const a of sysAlerts.values()) {
				if (a.triggered) activeAlerts++
			}
		}
		return { total: systems.length, online: up.length, avgCpu, avgRam, activeAlerts }
	}, [systems, alerts])

	return (
		<div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
			<div className="rounded-2xl border border-border/80 bg-card px-3.5 py-2.5 shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
				<div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
					<span>Fleet</span>
					<ServerIcon className="h-3.5 w-3.5 text-sky-400" />
				</div>
				<div className="mt-1 flex items-baseline gap-1.5">
					<span className="text-lg font-semibold tabular-nums tracking-tight sm:text-xl">
						{stats.online}/{stats.total}
					</span>
					<span className="text-[11px] text-emerald-500 dark:text-emerald-400 font-medium">online</span>
				</div>
			</div>

			<div className="rounded-2xl border border-border/80 bg-card px-3.5 py-2.5 shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
				<div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
					<span>Avg CPU</span>
					<CpuIcon className="h-3.5 w-3.5 text-emerald-400" />
				</div>
				<div className="mt-1 flex items-baseline gap-2">
					<span className="text-lg font-semibold tabular-nums tracking-tight sm:text-xl">{stats.avgCpu}%</span>
					<div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
						<div
							className="h-full w-full origin-left rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-transform duration-300"
							style={{ transform: `scaleX(${Math.min(100, stats.avgCpu) / 100})` }}
						/>
					</div>
				</div>
			</div>

			<div className="rounded-2xl border border-border/80 bg-card px-3.5 py-2.5 shadow-xs dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]">
				<div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
					<span>Avg RAM</span>
					<MemoryStickIcon className="h-3.5 w-3.5 text-violet-400" />
				</div>
				<div className="mt-1 flex items-baseline gap-2">
					<span className="text-lg font-semibold tabular-nums tracking-tight sm:text-xl">{stats.avgRam}%</span>
					<div className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
						<div
							className="h-full w-full origin-left rounded-full bg-gradient-to-r from-violet-400 to-sky-400 transition-transform duration-300"
							style={{ transform: `scaleX(${Math.min(100, stats.avgRam) / 100})` }}
						/>
					</div>
				</div>
			</div>

			<Link
				href={getPagePath($router, "desk")}
				className={cn(
					buttonVariants({ variant: "outline" }),
					"h-auto flex-col items-start justify-between rounded-2xl border-sky-400/30 bg-gradient-to-br from-sky-500/10 via-card to-emerald-500/10 px-3.5 py-2.5 text-left hover:border-sky-400/50"
				)}
			>
				<div className="flex w-full items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-600 dark:text-sky-300">
					<span>StandBy Desk</span>
					<ClockIcon className="h-3.5 w-3.5" />
				</div>
				<div className="mt-1 flex w-full items-center justify-between">
					<span className="text-sm font-semibold text-foreground">Launch Desk</span>
					<span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
						<ShieldCheckIcon className="h-3 w-3 text-emerald-400" />
						{stats.activeAlerts > 0 ? `${stats.activeAlerts} alert` : "Healthy"}
					</span>
				</div>
			</Link>
		</div>
	)
})

export default memo(() => {
	const { t } = useLingui()

	useEffect(() => {
		document.title = `${t`All Systems`} / Second Phone`
	}, [t])

	return useMemo(
		() => (
			<>
				<CommandBanner />
				<Suspense>
					<SystemsTable />
				</Suspense>
				<FooterRepoLink />
			</>
		),
		[]
	)
})
