# GitHub Issues

Issues, specs, and tickets live in `ihelprobotics/ihelp-ops`. Use `gh` for issue operations.

- **Publish a spec or ticket** with `gh issue create --repo ihelprobotics/ihelp-ops --title "<title>" --body-file <file>`.
- **Read a ticket** with `gh issue view <number> --json number,title,body,labels,comments`.
- **Find tickets** with `gh issue list` and the appropriate `--state` and `--label` filters.
- **Link a sub-issue** with `gh api --method POST repos/ihelprobotics/ihelp-ops/issues/<parent>/sub_issues -F sub_issue_id=<child-id>`. Get the child's database ID with `gh api repos/ihelprobotics/ihelp-ops/issues/<child> --jq .id`. If sub-issues are unavailable, put `Part of #<parent>` at the top of the child and list it on the parent.
- **Record a blocker** with `gh api --method POST repos/ihelprobotics/ihelp-ops/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-id>`, using the blocker's database ID. If dependencies are unavailable, put `Blocked by: #<number>` at the top of the child. Start work when all blockers are closed.
- **Comment** with `gh issue comment <number> --body-file <file>`. To close an issue with an explanation, post the comment before running `gh issue close <number>`.
- **Update labels** with `gh issue edit <number> --add-label "<label>"` or `--remove-label "<label>"`.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## Wayfinding

- Keep the map in an issue labeled `wayfinder:map`. Link tickets as sub-issues and label them `wayfinder:<type>`.
- Read tickets in the map's order. Pick the first open ticket without an assignee or an open blocker.
- Claim the ticket with `gh issue edit <number> --add-assignee @me` before working on it.
- Post the answer on the ticket, close it, and add the decision with a link to the map.
