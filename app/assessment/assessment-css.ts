import { BASE_CSS } from "@/app/ui/base-css";

export const ASSESSMENT_CSS = `
${BASE_CSS}
.assessment { max-width: 1040px; }
.assessment .top { align-items: flex-start; justify-content: space-between; }
.assessment .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 310px), 1fr)); gap: 16px; }
.assessment .card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius); padding: 20px; min-width: 0; }
.candidate-next { background: var(--accent-bg); border: 1px solid var(--accent-border); border-radius: 14px; padding: 16px 20px; }
.candidate-next h2 { margin: 0 0 6px; }
.candidate-next a { display: inline-flex; align-items: center; min-height: 44px; color: var(--accent-ink); font-weight: 650; }
.candidate-next p:last-child { margin-bottom: 0; }
.assessment h2 { font-size: 18px; color: var(--ink); padding: 0; margin: 26px 0 12px; }
.assessment h3 { font-size: 16px; margin: 0 0 8px; overflow-wrap: anywhere; }
.assessment p { margin: 0 0 12px; overflow-wrap: anywhere; }
.assessment .description { white-space: pre-wrap; }
.assessment form { display: grid; gap: 10px; }
.assessment form + form { margin-top: 12px; }
.assessment label { display: grid; gap: 4px; font-weight: 600; }
.assessment input:not([type=checkbox]), .assessment textarea, .assessment select {
  font: inherit; min-height: 44px; width: 100%; padding: 8px 10px; border: 1px solid var(--line);
  background: var(--surface); color: var(--ink); border-radius: var(--radius-sm);
}
.assessment textarea { resize: vertical; }
.assessment label.check { display: flex; align-items: center; min-height: 44px; gap: 8px; }
.assessment button {
  font: inherit; font-weight: 600; min-height: 44px; justify-self: start; padding: 8px 15px;
  border: 1px solid var(--line); background: var(--surface); color: var(--ink);
  border-radius: var(--radius-sm); cursor: pointer;
}
.assessment button.primary { background: var(--accent-solid); color: var(--on-solid); border-color: var(--accent-solid); }
.assessment button:disabled { opacity: .65; cursor: wait; }
.assessment .attachments { list-style: none; margin: 0 0 10px; padding: 0; }
.assessment .attachments a { display: flex; align-items: center; min-height: 44px; gap: 8px; overflow-wrap: anywhere; }
.assessment .filesize { color: var(--ink-2); white-space: nowrap; }
.assessment .copy-link { margin: 12px 0 0; display: grid; gap: 8px; }
.assessment .action-divider { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--line); }
.assessment .status { color: var(--accent-ink); font-weight: 600; }
@media (max-width: 500px) {
  .assessment .top { flex-wrap: wrap; }
  .assessment .card { padding: 16px; }
}
`;
