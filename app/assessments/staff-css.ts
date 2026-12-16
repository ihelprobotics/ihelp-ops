import { ASSESSMENT_CSS } from "@/app/assessment/assessment-css";

export const STAFF_ASSESSMENT_CSS = `
${ASSESSMENT_CSS}
.staff-assessments {
  --staff-evergreen: var(--brand-ink);
  --staff-evergreen-deep: var(--evergreen-deep);
  --staff-mint: var(--mint);
  --staff-slate: var(--ink-2);
  --staff-paper: var(--sunken);
  --staff-blue: var(--blue);
  --staff-blue-bg: var(--blue-bg);
  max-width: 1260px;
  padding: 22px 28px 72px;
}
.staff-assessments h2, .staff-assessments h3 { letter-spacing: -.02em; }
.staff-assessments h2 { margin: 0; font-size: 23px; }
.staff-assessments h3 { margin-bottom: 10px; font-size: 17px; }
.staff-assessments .staff-muted { color: var(--staff-slate); }
.staff-assessments .sr-only {
  position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.staff-assessments :focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.staff-assessments .portal-header { margin-bottom: 0; }
.staff-assessments .staff-button {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px;
  width: fit-content; padding: 8px 14px; border: 1px solid var(--line); border-radius: var(--radius-sm);
  background: var(--surface); color: var(--staff-evergreen); font-weight: 650; text-decoration: none;
}
.staff-assessments .staff-button:hover { background: var(--staff-paper); }
.staff-assessments .staff-button.primary { background: var(--accent-solid); color: var(--on-solid); border-color: var(--accent-solid); }
.staff-assessments .staff-button.primary:hover { background: var(--accent-solid-hover); }
.staff-task-actions { margin-top: 20px; padding: 16px; border: 1px solid var(--line);
  border-radius: var(--radius); background: var(--staff-paper); }
.staff-assessments .staff-task-actions h3 { margin: 0 0 8px; }
.staff-assessments label.staff-confirm-archive { display: inline-flex; justify-self: start; gap: 10px; cursor: pointer; }
.staff-confirm-archive input { margin: 0; width: 18px; height: 18px; flex: none; }
.staff-assessments .portal-hero .primary { background: var(--staff-mint); color: var(--staff-evergreen-deep); border-color: var(--staff-mint); flex: none; }
.staff-assessments .portal-hero .primary:focus-visible { outline-color: var(--on-solid); }
.staff-sections { display: flex; gap: 24px; border-bottom: 1px solid var(--line); margin: 15px 0 22px; }
.staff-sections a {
  display: flex; align-items: center; padding: 10px 2px; min-height: 46px; color: var(--staff-slate);
  font-weight: 650; border-bottom: 2px solid transparent; text-decoration: none;
}
.staff-sections a:hover, .staff-sections a[aria-current="page"] { color: var(--staff-evergreen); }
.staff-sections a[aria-current="page"] { border-bottom-color: var(--accent); }
.staff-queue { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin: 0 0 20px; }
.staff-queue a {
  display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 14px;
  background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 16px 18px;
  color: var(--staff-evergreen); font-weight: 650; text-decoration: none;
}
.staff-queue a:hover { background: var(--staff-paper); border-color: var(--accent); }
.staff-queue strong { font-size: 22px; font-variant-numeric: tabular-nums; }
.staff-panel { background: var(--surface); border: 1px solid var(--line); border-radius: 14px; min-width: 0; box-shadow: var(--shadow); }
.staff-panel-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 22px 22px 15px; }
.staff-panel-heading p { margin: 5px 0 0; color: var(--staff-slate); }
.staff-assessments .staff-search { display: flex; gap: 7px; width: min(100%, 330px); flex: none; }
.staff-assessments .staff-search input { min-width: 0; }
.staff-assessments .staff-search button { padding-inline: 11px; }
.staff-filters { display: flex; flex-wrap: wrap; gap: 7px; margin: 0 22px 15px; }
.staff-filters a {
  display: inline-flex; align-items: center; min-height: 40px; padding: 6px 12px; border: 1px solid var(--line);
  border-radius: 8px; font-size: 13px; font-weight: 650; color: var(--staff-slate); text-decoration: none;
}
.staff-filters a:hover, .staff-filters a[aria-current="page"] { border-color: var(--accent); color: var(--accent-ink); background: var(--accent-bg); }
.staff-list { padding: 0; margin: 0; list-style: none; }
.staff-list-heading, .staff-row {
  display: grid; grid-template-columns: minmax(160px, 1.9fr) minmax(120px, .86fr) minmax(115px, 1.15fr) minmax(100px, .83fr) 16px;
  align-items: center; gap: 16px; padding: 0 22px;
}
.staff-list-heading { min-height: 40px; background: var(--staff-paper); color: var(--staff-slate); font-size: 12px; font-weight: 700; }
.staff-row, .staff-library-row {
  min-height: 70px; padding-block: 10px; color: var(--ink); border-top: 1px solid var(--line-soft);
  overflow-wrap: anywhere; text-decoration: none;
}
.staff-row:hover, .staff-library-row:hover { background: var(--staff-paper); text-decoration: none; }
.staff-row:focus-visible, .staff-library-row:focus-visible { outline-offset: -2px; }
.staff-person { min-width: 0; }
.staff-person strong, .staff-person small { display: block; }
.staff-person small { margin-top: 3px; color: var(--staff-slate); font-size: 12px; }
.staff-stage-cell { min-width: 0; }
.staff-stage-cell small { display: block; margin-top: 4px; }
.staff-cell-label { display: none; }
.staff-reviewer, .staff-task { color: var(--staff-slate); font-size: 14px; }
.staff-row-arrow { color: var(--accent-ink); font-size: 17px; }
.staff-assessments .stage {
  justify-self: start; width: fit-content; max-width: 100%; padding: 4px 8px; border-radius: 6px; font-size: 12px;
  font-weight: 650; color: var(--staff-slate); background: var(--staff-paper); overflow-wrap: anywhere;
}
.staff-assessments :is(.stage-submitted, .stage-claimed) { background: var(--staff-blue-bg); color: var(--staff-blue); }
.staff-assessments :is(.stage-approved, .stage-confirmed) { background: var(--accent-bg); color: var(--accent-ink); }
.staff-assessments .stage-changes_requested { background: var(--amber-bg); color: var(--amber); }
.staff-pagination { display: flex; align-items: center; justify-content: space-between; min-height: 46px; gap: 10px; border-top: 1px solid var(--line-soft); padding: 0 22px; color: var(--staff-slate); font-size: 13px; }
.staff-pagination nav { display: flex; gap: 16px; }
.staff-pagination a { display: inline-flex; align-items: center; min-height: 44px; }
.staff-empty { padding: 28px 22px; }
.staff-empty p { margin-block: 4px 8px; color: var(--staff-slate); }
.staff-inner { padding: 22px; }
.staff-inner h2 { margin-bottom: 10px; }
.staff-stack { display: grid; align-content: start; gap: 16px; min-width: 0; }
.staff-detail-grid { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); align-items: start; gap: 18px; }
.staff-record-heading { display: flex; gap: 12px; align-items: flex-start; justify-content: space-between; margin-bottom: 16px; }
.staff-record-heading > div { min-width: 0; }
.staff-record-heading h2 { font-size: clamp(22px, 3vw, 30px); overflow-wrap: anywhere; }
.staff-record-heading p { color: var(--staff-slate); margin: 5px 0 0; }
.staff-back { display: inline-flex; align-items: center; min-height: 44px; margin: 0 0 8px; color: var(--accent-ink); font-weight: 650; }
.staff-facts { margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.staff-facts dt { color: var(--staff-slate); font-size: 13px; }
.staff-facts dd { margin: 3px 0 0; font-weight: 650; overflow-wrap: anywhere; }
.staff-assessment-title { font-weight: 650; }
.staff-note { margin-top: 14px; padding: 12px 14px; border-radius: 8px; background: var(--staff-paper); overflow-wrap: anywhere; }
.staff-note p { margin: 4px 0 0; }
.staff-decision { border-top: 3px solid var(--accent); }
.staff-disclosure summary { display: list-item; padding-block: 10px; min-height: 44px; cursor: pointer; color: var(--staff-evergreen); font-weight: 650; }
.staff-disclosure p { margin-top: 6px; }
.staff-divider { border-top: 1px solid var(--line); margin-top: 5px; }
.staff-assessments .staff-options { display: grid; gap: 5px; margin: 0; padding: 0; border: 0; }
.staff-options legend { font-weight: 650; margin-bottom: 4px; }
.staff-assessments .staff-options label, .staff-assessments label.check {
  display: flex; align-items: flex-start; gap: 9px; min-height: 44px; padding: 10px;
  border: 1px solid var(--line); border-radius: 8px; font-weight: 500;
}
.staff-assessments input:is([type=radio], [type=checkbox]) { width: 17px; min-height: 17px; height: 17px; padding: 0; margin: 2px 0 0; flex: none; accent-color: var(--accent); }
.staff-assessments .danger-button { border-color: var(--danger); color: var(--danger); }
.staff-library-row { display: grid; align-items: center; grid-template-columns: minmax(0, 1fr) 70px 16px; padding-inline: 22px; gap: 14px; }
.staff-library-row > span:first-of-type { color: var(--staff-slate); font-size: 13px; }
.staff-publisher { max-width: 760px; }
.staff-assessments .attachments li + li { border-top: 1px solid var(--line-soft); }
.staff-assessments .attachments .filesize { margin-left: auto; font-size: 12px; }

@media (max-width: 770px) {
  .staff-assessments { padding: 16px 14px 48px; }
  .staff-sections { gap: 14px; flex-wrap: wrap; }
  .staff-sections a { min-height: 44px; font-size: 14px; }
  .staff-panel-heading { flex-wrap: wrap; padding: 18px 14px 12px; }
  .staff-assessments .staff-search { width: 100%; }
  .staff-filters { margin-inline: 14px; }
  .staff-detail-grid { grid-template-columns: 1fr; }
  .staff-inner { padding: 16px; }
}
@media (max-width: 680px) {
  .staff-list-heading { display: none; }
  .staff-row {
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) 18px;
    grid-template-areas: "person person arrow" "stage stage stage" "task reviewer reviewer";
    align-items: start; gap: 10px 14px; padding: 16px 14px;
  }
  .staff-person { grid-area: person; }
  .staff-stage-cell { grid-area: stage; display: flex; align-items: center; flex-wrap: wrap; gap: 5px 8px; }
  .staff-stage-cell small { margin: 0; }
  .staff-task { grid-area: task; }
  .staff-reviewer { grid-area: reviewer; }
  .staff-cell-label { display: block; margin-bottom: 2px; font-size: 12px; font-weight: 650; color: var(--ink); }
  .staff-row .staff-row-arrow { grid-area: arrow; }
}
@media (max-width: 440px) {
  .staff-queue { gap: 8px; }
  .staff-queue a { grid-template-columns: minmax(0, 1fr) auto; gap: 6px; padding: 10px; font-size: 13px; }
  .staff-queue a span[aria-hidden] { display: none; }
  .staff-record-heading { flex-direction: column; }
}
`;
