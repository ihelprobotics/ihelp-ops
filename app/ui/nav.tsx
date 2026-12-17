import Link from "next/link";
import AccountMenu from "./account-menu";
import MobileNavigation from "./mobile-navigation";
import { isAdmin, canPlan, canManageAssessments } from "@/app/lib/roles";

const PAGES = [
  { href: "/", key: "board", label: "Board" },
  { href: "/mitra", key: "mitra", label: "MITRA build" },
  { href: "/sentinel", key: "sentinel", label: "SENTINEL build" },
  { href: "/spatialcast", key: "spatialcast", label: "SpatialCast build" },
  { href: "/new", key: "new", label: "New task" },
  { href: "/agents", key: "agents", label: "Agents" },
  { href: "/plan", key: "plan", label: "Plan" },
  { href: "/team", key: "team", label: "Team" },
  { href: "/leave", key: "leave", label: "Leave" },
  { href: "/me", key: "me", label: "Me" },
  { href: "/analytics", key: "analytics", label: "Analytics" },
  { href: "/assessments", key: "assessments", label: "Assessments" },
  { href: "/admin", key: "admin", label: "Admin" },
] as const;

export type NavKey = (typeof PAGES)[number]["key"];

export default function Nav({ current, role, email }: { current: NavKey; role: string; email?: string | null }) {
  const shown = PAGES.filter(({ key }) => {
    if (key === "admin") return isAdmin(role);
    if (key === "plan") return canPlan(role);
    if (key === "assessments") return canManageAssessments(role);
    return true;
  });
  const links = shown.map((page) => {
    const active = page.key === current ? "page" : undefined;
    // The upload workspace requires a fresh document to pick up its CSP.
    return page.key === "assessments" || current === "assessments" ||
      page.key === "mitra" || page.key === "sentinel" || page.key === "spatialcast"
      ? <a key={page.key} href={page.href} aria-current={active}>{page.label}</a>
      // These routes check live account access and can query GitHub. Start that
      // work when someone chooses a destination.
      : <Link key={page.key} href={page.href} prefetch={false} aria-current={active}>{page.label}</Link>;
  });
  return (
    <div className="nav-with-account">
      <nav className="portal-desktop-nav" aria-label="Main navigation">{links}</nav>
      <MobileNavigation current={PAGES.find((page) => page.key === current)!.label}>{links}</MobileNavigation>
      <AccountMenu email={email} role={role} />
    </div>
  );
}
