import Dashboard from "./board";
import { requireDashboardSession } from "./lib/page-session";
import { Suspense } from "react";
import { PLAN_BOARDS } from "./lib/plan-boards";
import PlanCard from "./ui/plan-card";
import { LoadingIndicator } from "./ui/loading-indicator";

export default async function BoardPage() {
  const { user } = await requireDashboardSession();
  const { email, login, role, tier, pod } = user;
  const plans = <section className="plans" aria-label="Build plans">
    {Object.values(PLAN_BOARDS).map((board) => (
      <Suspense key={board.key} fallback={<div className="plan-card"><b>{board.title}</b><LoadingIndicator label="Loading project plan…" /></div>}>
        <PlanCard board={board} />
      </Suspense>
    ))}
  </section>;
  return <Dashboard me={{ email, login, role, tier, pod }} plans={plans} />;
}
