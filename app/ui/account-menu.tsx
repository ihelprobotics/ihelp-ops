import { endSession } from "@/app/lib/sign-out";

export default function AccountMenu({ email, role }: { email?: string | null; role: string }) {
  if (!email) return null;
  return (
    <details className="account-menu">
      <summary>Account</summary>
      <div className="account-content">
        <strong>{email}</strong>
        <span>{role === "assessment_candidate" ? "Assessment candidate" : role.toUpperCase()}</span>
        <form action={endSession}>
          <button type="submit">Sign out</button>
        </form>
      </div>
    </details>
  );
}
