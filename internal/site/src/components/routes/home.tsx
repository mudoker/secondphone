import { useLingui } from "@lingui/react/macro"
import { useStore } from "@nanostores/react"
import { memo, Suspense, useEffect, useMemo } from "react"
import { FooterRepoLink } from "@/components/footer-repo-link"
import SystemsTable from "@/components/systems-table/systems-table"
import { $alerts, $systems } from "@/lib/stores"

const StatusStrip = memo(() => {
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
		<div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-1 pb-2.5 text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
			<div className="flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
				<span className="inline-flex items-center gap-2 text-foreground font-medium">
					<span className="h-1.5 w-1.5 rounded-full bg-[#d8c39e]" />
					{stats.online}/{stats.total} Online
				</span>
				<span>CPU {stats.avgCpu}%</span>
				<span>RAM {stats.avgRam}%</span>
				<span>{stats.activeAlerts > 0 ? `${stats.activeAlerts} Alert` : "Nominal"}</span>
			</div>
			<span className="hidden sm:inline text-[10px] opacity-60">Swipe right for Desk</span>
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
				<StatusStrip />
				<Suspense>
					<SystemsTable />
				</Suspense>
				<FooterRepoLink />
			</>
		),
		[]
	)
})
