"use client";

import { useState } from "react";
import { AssessmentAction, CopyInvitationLink } from "@/app/assessment/assessment-action";

export default function Invitations({ actorId, leads, allowPreapproval }: {
  actorId: string;
  leads: { id: string; label: string }[];
  allowPreapproval: boolean;
}) {
  const [registeredEmail, setRegisteredEmail] = useState("");
  return (
    <div className="staff-detail-grid">
      <section className="staff-panel staff-inner" aria-labelledby="invite-candidate">
        <h2 id="invite-candidate">Invite a candidate</h2>
        <p className="staff-muted">Register the personal email they use with Google and their GitHub username.</p>
        <AssessmentAction action="invite" label="Save invitation" success="Invitation saved."
          onSaved={(fields) => setRegisteredEmail(String(fields.email).trim().toLowerCase())}>
          <label>Personal Google email<input name="email" type="email" maxLength={254} required /></label>
          <label>Personal GitHub username<input name="githubLogin" maxLength={39} required /></label>
          {allowPreapproval && (
            <label>Assigned reviewer
              <select name="leadId" defaultValue={actorId}>
                {leads.map((lead) => <option key={lead.id} value={lead.id}>{lead.label}</option>)}
              </select>
            </label>
          )}
        </AssessmentAction>
      </section>
      <div className="staff-stack">
        <section className="staff-panel staff-inner" aria-labelledby="invite-next">
          <h2 id="invite-next">Send the sign-in link</h2>
          {registeredEmail ? <p>Share the link with <strong>{registeredEmail}</strong> and ask them to use that Google account.</p>
            : <p className="staff-muted">Save the invitation to prepare the candidate’s sign-in link.</p>}
          {registeredEmail && <CopyInvitationLink />}
        </section>
        {allowPreapproval && (
          <details className="staff-panel staff-inner staff-disclosure">
            <summary>Pre-approve a dashboard member</summary>
            <p className="staff-muted">Register a Google email for someone who already has standard dashboard access approval.</p>
            <AssessmentAction action="preapprove" label="Approve email" success="This email can now sign in to the standard dashboard.">
              <label>Google email<input name="email" type="email" maxLength={254} required /></label>
            </AssessmentAction>
          </details>
        )}
      </div>
    </div>
  );
}
