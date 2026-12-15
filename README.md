# iHelp Ops

Internal operations platform. One place where work is started, tracked and
proven, for a team that is part human and part AI agent.

**The organising idea:** status is derived from artifacts, never typed. A task
moves because a branch was created, a commit landed, a PR opened, a human
approved, a merge happened. There is no field anywhere in this product where a
person types how far along they are.

## Run it

```bash
npm install
cp .env.example .env.local     # fill in the values it names
# apply db/schema.sql, then schema-people.sql, schema-people-growth.sql,
# then schema-note-access.sql, schema-leave-rls.sql, schema-ledger-rls.sql,
# schema-role-audit.sql, schema-chat.sql, schema-constraints.sql, schema-assessment.sql,
# then schema-portal-improvements.sql
npm run dev
```

Full instructions: `docs/08-complete-build-guide.md`.

## Assessment workspace

Apply `db/schema-assessment.sql` before deploying the new sign-in rules.
Existing active members can sign in with their approved Google email. On a fresh
database, insert the first CTO or founder’s email and role into `app_user` before
signing in. The CTO or founder can pre-approve additional dashboard members on
**Admin → People**.

Apply `db/schema-portal-improvements.sql` to the existing Production database
before deploying portal improvement code. It adds the permissions and tables
for assessment changes, leave date changes, and safe Plan publication retries.

For assessment materials, set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in
the server environment. The migration configures the private
`assessment-materials` bucket on Supabase. The Google OAuth audience must
permit the personal Google accounts you invite. Leads, the CTO, and the
founder can register candidates, publish cards, and copy the sign-in link to
share.

### Local assessment demo

Run `npm run demo:assessment` from this checkout and open the URL printed in the
terminal. The launcher builds the current code and seeds sample staff and
candidate accounts in a temporary local database. The first run may download
dependencies. Google sign-in, GitHub reads, and attachment storage use local
fixtures. Choose **Stop local preview** on the launcher page when finished.

## The handbooks

`docs/10-using-the-platform.md` covers everything, for everybody. Four shorter
handbooks cover one role each — what that person can do, and what their day
looks like:

```bash
node ops/handbooks/build.mjs     # -> ops/handbooks/{member,lead,cto,founder}.html
```

They are generated, not written. The access table in each comes from
`app/lib/roles.ts` — the same file `/admin` renders and the checks import — so a
permission cannot change in the code without changing in every handbook, and
cannot be described in a handbook without being real. Rebuild after touching
roles.

`docs/handbooks/*.pdf` are the same five documents, printed for handing out —
A4, light palette, page numbers.

```bash
node ops/handbooks/pdf.mjs        # -> docs/handbooks/*.pdf  (run build.mjs first)
```

They are rendered from the HTML by a headless browser rather than written
separately, so the PDF and the page cannot say different things. The full
handbook comes from `docs/10` through a small Markdown subset in the same
script — no renderer dependency for one file, and it asserts nothing was
dropped. The script borrows whichever Chromium is already installed; if it finds
none it says where it looked and gives the print settings to do it by hand.

## Check it

Each of these refuses to run without a real database, because a check that
passes against nothing proves nothing.

```bash
npm run test:signin     # a refusal and a failure, told apart      (needs npm run dev)
npm run test:rls        # the policies, and that withUser makes them apply
npm run test:people     # leave, the digest's filter, and the person page
npm run test:webhook    # the seven rungs of the progress ladder  (needs npm run dev)
npm run test:pages      # the four screens, signed in as three people (needs npm run dev)
npm run test:analytics  # every figure on /analytics, from seeded rows  (needs npm run dev)
npm run test:assign     # who may take work, across every repo      (needs npm run dev)
npm run test:admin      # roles, tiers, and who may change them     (needs npm run dev)
npm run test:assessment # starts the production build against a test database
npm run test:portal     # initializes an empty loopback database and runs portal checks
npm run test:chat       # talking to an agent, and who cannot read it (needs npm run dev)
npm run test:create     # opening a task, and what it refuses      (needs npm run dev)
npm run test:dispatch   # who may turn a conversation into a run   (needs npm run dev)
```

`test:webhook` and `test:pages` take `WEBHOOK_URL` / `PAGE_URL` to run against
the deployment instead of localhost. All four write only under fixture names and
assert that they left nothing behind.

`test:assessment` exercises the production build against a migrated test
database. Local Google, Storage, and GitHub fixtures let it exercise sign-in,
file access, and the standard dashboard without contacting the live services.
For the full local portal check, build first, set `PORTAL_TEST_DATABASE_URL` to
an empty disposable database on loopback, and run `npm run test:portal`.

## Read the docs in this order

| File | What |
|---|---|
| `docs/00-brief.md` | The company, the problem, who uses this |
| `docs/01-architecture.md` | How the pieces fit |
| `docs/02-data-model.md` | Tables, views, row-level security |
| `docs/03-features.md` | Page by page, with acceptance criteria |
| `docs/04-step1-build.md` | Build everything, locally |
| `docs/05-step2-golive.md` | Deploy and connect |
| `docs/06-non-negotiables.md` | Decisions not to re-litigate |
| `docs/07-operating-model.md` | How the company runs |
| `docs/08-complete-build-guide.md` | Every step, in detail |

`CLAUDE.md` is loaded automatically by Claude Code in every session.

## Two dependencies outside this app

**Agents that change code do not run here.** `POST /api/agents/run` dispatches a GitHub
Actions workflow named `agent-run.yml`, which must live in whichever repository
the agents work on — set that repo as `OPS_REPO`. That workflow, the agent
definitions in `.claude/agents/`, and `CODEOWNERS` are the only pieces of this
system that live outside this project.

**Talking to an agent calls Claude directly.** `POST /api/chat` streams an
answer back to the task page, and needs `ANTHROPIC_API_KEY` in this app's own
environment — the agent-run workflow's copy is a GitHub Actions secret, which is
write-only and cannot be read back. That conversation can read the repository
and nothing else: no edit, no commit, no pull request. Without the key the route
says so by name and the rest of the platform is unaffected.
