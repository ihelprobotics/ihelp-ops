const TEMPLATES = {
  Bug: "## What happened\n\n## Steps to reproduce\n\n## Expected behavior\n\n## How to verify the fix\n",
  Feature: "## User need\n\n## Proposed behavior\n\n## Acceptance criteria\n",
  Chore: "## Work to do\n\n## Reason\n\n## Verification\n",
};

export default function TaskTemplates({ disabled, onInsert }: { disabled: boolean; onInsert: (template: string) => void }) {
  return (
    <div className="task-templates" role="group" aria-label="Description templates">
      {Object.entries(TEMPLATES).map(([name, template]) => (
        <button key={name} className="flat" type="button" disabled={disabled} onClick={() => onInsert(template)}>
          Add {name} template
        </button>
      ))}
    </div>
  );
}
