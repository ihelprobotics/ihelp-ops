import Dashboard from "./board";
import { requireDashboardSession } from "./lib/page-session";

export default async function BoardPage() {
  const { user } = await requireDashboardSession();
  const { email, login, role, tier, pod } = user;
  return <Dashboard me={{ email, login, role, tier, pod }} />;
}
