import { endSession } from "@/app/lib/sign-out";
import ThemePreference from "./theme-preference";
import SessionRefresh from "./session-refresh";

export default function AccountMenu({ email, role }: { email?: string | null; role: string }) {
  if (!email) return null;
  const roleName = role === "assessment_candidate" ? "Assessment candidate"
    : role === "cto" ? "CTO" : role.charAt(0).toUpperCase() + role.slice(1);
  return (
    <details className="account-menu">
      <SessionRefresh />
      <summary className="portal-menu-trigger">
        <span className="account-avatar" aria-hidden="true">{email.charAt(0).toUpperCase()}</span>
        <span>Account</span>
        <span className="menu-chevron" aria-hidden="true" />
      </summary>
      <div className="account-content">
        <div className="account-identity">
          <strong>{email}</strong>
          {roleName && <span className="account-role">{roleName}</span>}
        </div>
        <ThemePreference />
        <form action={endSession} data-portal-destination="/login">
          <button type="submit" className="account-sign-out">Sign out <span aria-hidden="true">↗</span></button>
        </form>
      </div>
    </details>
  );
}
