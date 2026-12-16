import Link from "next/link";
import type { AssessmentCandidate } from "@/app/lib/assessment-model";

export type AssessmentQuery = Record<string, string | undefined>;

export function assessmentHref(query: AssessmentQuery = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
  return "/assessments" + (params.size ? "?" + params : "");
}

export function candidateStage(candidate: AssessmentCandidate) {
  return candidate.state === "invited" ? candidate.attempt_state ?? "invited" : candidate.state;
}

const LABELS = {
  invited: "Invited",
  claimed: "In progress",
  submitted: "Ready for review",
  changes_requested: "Changes requested",
  approved: "Ready to confirm",
  released: "Released",
  confirmed: "Confirmed",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

export function CandidateStatus({ candidate }: { candidate: AssessmentCandidate }) {
  const stage = candidateStage(candidate);
  return <span className={`stage stage-${stage}`}>{LABELS[stage]}</span>;
}

const FILTERS = [
  ["all", "All candidates"],
  ["submitted", "To review"],
  ["approved", "To confirm"],
  ["invited", "Invited"],
  ["closed", "Closed"],
] as const;

function timeWaiting(since: string) {
  const hours = Math.max(0, Math.floor((Date.now() - Date.parse(since)) / 3_600_000));
  if (hours < 1) return "Under an hour";
  if (hours < 24) return hours === 1 ? "1 hour" : `${hours} hours`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

export function candidateDirectory(candidates: AssessmentCandidate[], section: string, query: AssessmentQuery) {
  const assignments = section === "assignments";
  const scope = assignments
    ? candidates.filter((person) => person.state === "invited" && person.attempt_id && person.attempt_state !== "approved")
    : candidates;
  const filter = assignments ? "all" : FILTERS.find(([value]) => value === query.filter)?.[0] ?? "all";
  const q = query.q?.trim().slice(0, 120) ?? "";
  const needle = q.toLowerCase();
  const matches = scope.filter((person) => {
    const stage = candidateStage(person);
    const stageMatch = filter === "all" || stage === filter ||
      (filter === "closed" && (stage === "confirmed" || stage === "declined" || stage === "withdrawn"));
    return stageMatch && [person.email, person.github_login, person.task_title, person.lead_label]
      .some((value) => value?.toLowerCase().includes(needle));
  });
  const oldest = query.sort === "oldest";
  if (oldest) matches.sort((a, b) => (a.waiting_since ?? "").localeCompare(b.waiting_since ?? ""));
  const pageSize = 12;
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const page = Math.min(pageCount, Math.max(1, Number.parseInt(query.page ?? "", 10) || 1));
  const listQuery = {
    section: assignments ? section : undefined,
    filter: filter === "all" ? undefined : filter,
    q,
    sort: oldest ? "oldest" : undefined,
    page: page === 1 ? undefined : String(page),
  };
  return { scope, matches, page, pageCount, pageSize, listQuery, filter, q, assignments };
}

export default function CandidateDirectory({ candidates, section, query }: {
  candidates: AssessmentCandidate[];
  section: string;
  query: AssessmentQuery;
}) {
  const { scope, matches, page, pageCount, pageSize, listQuery, filter, q, assignments } =
    candidateDirectory(candidates, section, query);
  const start = (page - 1) * pageSize;
  return (
    <section className="staff-panel" aria-labelledby="candidate-directory">
      <div className="staff-panel-heading">
        <div>
          <h2 id="candidate-directory">{assignments ? "Active assignments" : "Candidates"}</h2>
          <p>{assignments ? "See who has claimed each task. Open a candidate to review work or release a claim." : "Open a candidate to see their work and the next available action."}</p>
        </div>
        <form action="/assessments" method="get" className="staff-search" role="search">
          {listQuery.section && <input type="hidden" name="section" value={listQuery.section} />}
          {listQuery.filter && <input type="hidden" name="filter" value={listQuery.filter} />}
          <label className="sr-only" htmlFor="candidate-search">Search candidates</label>
          <input id="candidate-search" type="search" name="q" defaultValue={q} maxLength={120} placeholder="Search candidates" />
          <label className="sr-only" htmlFor="candidate-order">Candidate order</label>
          <select id="candidate-order" name="sort" defaultValue={listQuery.sort ?? ""}>
            <option value="">Default order</option><option value="oldest">Oldest first</option>
          </select>
          <button type="submit">Search</button>
        </form>
      </div>

      {!assignments && (
        <nav className="staff-filters" aria-label="Filter by stage">
          {FILTERS.map(([value, label]) => (
            <Link key={value} aria-current={filter === value ? "page" : undefined}
              href={assessmentHref({ q, sort: listQuery.sort, filter: value === "all" ? undefined : value })}>
              {label}
            </Link>
          ))}
        </nav>
      )}

      {matches.length ? (
        <>
          <div className="staff-list-heading" aria-hidden="true">
            <span>Candidate</span><span>Stage</span><span>Assessment task</span><span>Reviewer</span><span />
          </div>
          <ul className="staff-list" aria-label={assignments ? "Active assignments" : "Candidates"}>
            {matches.slice(start, start + pageSize).map((person) => (
              <li key={person.id}>
                <Link className="staff-row" href={assessmentHref({ ...listQuery, candidate: person.id })}>
                  <span className="staff-person"><strong>{person.email}</strong><small>@{person.github_login}</small></span>
                  <span className="staff-stage-cell">
                    <CandidateStatus candidate={person} />
                    {person.waiting_since && (person.attempt_state === "submitted" || person.attempt_state === "approved") && (
                      <small className="staff-muted">{timeWaiting(person.waiting_since)} waiting · Since{" "}
                        <time dateTime={person.waiting_since}>{new Date(person.waiting_since).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</time>
                      </small>
                    )}
                  </span>
                  <span className="staff-task"><span className="staff-cell-label">Assessment task</span>{person.task_title ?? "Unclaimed"}</span>
                  <span className="staff-reviewer"><span className="staff-cell-label">Reviewer</span>{person.lead_label ?? "Unassigned"}</span>
                  <span className="staff-row-arrow" aria-hidden="true">→</span>
                </Link>
              </li>
            ))}
          </ul>
          <div className="staff-pagination">
            <span>{start + 1}–{Math.min(start + pageSize, matches.length)} of {matches.length}</span>
            {pageCount > 1 && (
              <nav aria-label="Candidate pages">
                {page > 1 && <Link href={assessmentHref({ ...listQuery, page: String(page - 1) })}>Previous</Link>}
                {page < pageCount && <Link href={assessmentHref({ ...listQuery, page: String(page + 1) })}>Next</Link>}
              </nav>
            )}
          </div>
        </>
      ) : (
        <div className="staff-empty">
          <strong>{scope.length ? "No matching candidates" : assignments ? "No active assignments" : "No candidates yet"}</strong>
          <p>{scope.length ? "Try a different search or stage." : assignments ? "Claims will appear here when candidates select a task." : "Register a candidate to get started."}</p>
          {scope.length > 0 && <Link href={assessmentHref({ section: listQuery.section })}>Clear filters</Link>}
          {!scope.length && !assignments && <Link href={assessmentHref({ section: "invitations" })}>Invite a candidate</Link>}
        </div>
      )}
    </section>
  );
}
