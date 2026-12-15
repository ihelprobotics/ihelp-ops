// The screens, in the header of each of them.
//
// No hooks and no server-only imports, so the same component works inside the
// client board and inside the server-rendered people pages. Which one you are
// on is passed in rather than read from a router — a router hook here would
// make this client-only and force every page that wants a header to become a
// client component with it.

import Link from "next/link";
import AccountMenu from "./account-menu";
import { isAdmin, canPlan, canManageAssessments } from "@/app/lib/roles";

const PAGES = [
  { href: "/", key: "board", label: "Board" },
  { href: "/new", key: "new", label: "New task" },
  // The way in to a conversation. Before this existed the chat lived only in a
  // section of one task page, so unless you had already opened the right task
  // there was no route to an agent from anywhere in the product.
  { href: "/agents", key: "agents", label: "Agents" },
  // Turning one prompt into a set of issues. Shown to the roles that may do it
  // — tidiness, not security: the page and both routes check canPlan()
  // themselves, and somebody who types the URL gets the reason and where to go
  // instead, rather than a blank screen.
  { href: "/plan", key: "plan", label: "Plan" },
  { href: "/team", key: "team", label: "Team" },
  { href: "/leave", key: "leave", label: "Leave" },
  { href: "/me", key: "me", label: "Me" },
  { href: "/analytics", key: "analytics", label: "Analytics" },
  { href: "/assessments", key: "assessments", label: "Assessments" },
  { href: "/admin", key: "admin", label: "Admin" },
] as const;

export type NavKey = (typeof PAGES)[number]["key"];

/**
 * `role` rather than a flag per link.
 *
 * This took a flag — `admin` — and every page that rendered the nav had to
 * remember to pass it. Adding a second role-gated screen would have meant
 * touching eleven call sites and getting all eleven right, and the failure mode
 * is silent: the link simply does not appear, on exactly the pages somebody
 * would have looked for it. That is how the Agents screen ended up reachable
 * only by typing its URL. So the nav is told who is looking and works the rest
 * out from app/lib/roles.ts, the same table /admin renders.
 *
 * Hiding a link is tidiness, never security. Every page and every route behind
 * one checks the role itself, and somebody who types the URL gets the reason
 * and somewhere to go instead of a blank screen.
 */
export default function Nav({ current, role, email }: { current: NavKey; role: string; email?: string | null }) {
  const shown = PAGES.filter(({ key }) => {
    if (key === "admin") return isAdmin(role);
    if (key === "plan") return canPlan(role);
    if (key === "assessments") return canManageAssessments(role);
    return true;
  });
  return (
    <div className="nav-with-account">
    <nav className="nav" aria-label="Main navigation">
      {shown.map((p) => {
        const className = p.key === current ? "on" : "";
        // The upload page has its own document security policy. A client-side
        // transition would keep the policy of the previously loaded document.
        return p.key === "assessments" || current === "assessments"
          ? <a key={p.key} href={p.href} className={className} aria-current={className ? "page" : undefined}>{p.label}</a>
          : <Link key={p.key} href={p.href} className={className} aria-current={className ? "page" : undefined}>{p.label}</Link>;
      })}
    </nav>
    <AccountMenu email={email} role={role} />
    </div>
  );
}

// The nav's own styling lives in app/ui/base-css.ts with the rest of the
// shell, because every screen that renders this component already includes it.
// A second stylesheet exported from here was a second place for the same rules
// to be written, and the copy went stale the moment the palette changed.
