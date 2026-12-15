import type { upcomingLeave } from "@/app/lib/upcoming-leave";

export default function Upcoming({ dates }: { dates: Awaited<ReturnType<typeof upcomingLeave>> }) {
  return <section aria-label="Upcoming approved leave">
    <h2>Upcoming approved leave</h2>
    <div className="card">
      {!dates.length && <p>No approved leave in the next 30 days.</p>}
      {dates.map((entry) => <div className="row" key={entry.id}>
        <span className="when">{entry.starts_on === entry.ends_on
          ? entry.starts_on + (entry.half_day ? " (half day)" : "")
          : `${entry.starts_on} → ${entry.ends_on}`}</span>
        <span>{entry.name ?? "Team member"}{entry.pod && ` · ${entry.pod}`}</span>
      </div>)}
    </div>
  </section>;
}
