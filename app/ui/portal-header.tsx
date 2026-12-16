import type { ReactNode } from "react";
import Nav, { type NavKey } from "./nav";
import AccountMenu from "./account-menu";

export default function PortalHeader({ current, role, email, title, description, back, actions }: {
  current?: NavKey;
  role: string;
  email?: string | null;
  title: string;
  description?: ReactNode;
  back?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="portal-header">
      <div className="portal-site-row">
        <span className="portal-wordmark">iHelp Ops</span>
        {current ? <Nav current={current} role={role} email={email} /> : <AccountMenu email={email} role={role} />}
      </div>
      <div className="portal-hero">
        <div className="portal-heading">
          {back}
          <h1>{title}</h1>
          {description && <p className="portal-description">{description}</p>}
        </div>
        {actions && <div className="portal-hero-actions">{actions}</div>}
      </div>
    </header>
  );
}
