// Local walkthrough using sample accounts and the production build of this checkout.
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const tempRoot = resolve(tmpdir());
const tempPrefix = "ihelp-assessment-demo-";
const previewDir = await mkdtemp(join(tempRoot, tempPrefix));
const project = join(previewDir, "app");
const toolsDir = join(previewDir, "tools");
const next = join(project, "node_modules", "next", "dist", "bin", "next");
const loopback = "127.0.0.1";
const buildEnv = {
  ...process.env, NODE_OPTIONS: "", NEXT_TELEMETRY_DISABLED: "1",
  DATABASE_URL: "", AUTH_SECRET: "", NEXTAUTH_SECRET: "", AUTH_GOOGLE_ID: "", AUTH_GOOGLE_SECRET: "",
  GH_DISPATCH_TOKEN: "", GH_WEBHOOK_SECRET: "", ANTHROPIC_API_KEY: "", RESEND_API_KEY: "",
  SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "",
};
const salt = "authjs.session-token";
const secret = randomBytes(32).toString("hex");
const storageKey = randomBytes(24).toString("hex");
const stopKey = randomBytes(16).toString("hex");
const identities = {
  candidate: { name: "Alex Rivera", email: "alex.candidate@example.test", subject: "demo-alex" },
  submitted: { name: "Sam Chen", email: "sam.candidate@example.test", subject: "demo-sam" },
  approved: { name: "Jordan Lee", email: "jordan.candidate@example.test", subject: "demo-jordan" },
  staff: { name: "Morgan Patel", email: "morgan.staff@example.test", subject: "demo-morgan" },
};
const objects = new Map();
const signedUploads = new Map();
let app, cluster, clusterStarted, appUrl, launcherUrl, encode, setup, stopping;

async function runSetup(args, cwd) {
  if (stopping) throw new Error("Demo stopped.");
  setup = spawn(process.execPath, args, { cwd, env: buildEnv, windowsHide: true, stdio: "inherit" });
  try {
    const [code] = await once(setup, "exit");
    if (code !== 0) throw new Error("Could not prepare the demo. Check the install or build output above.");
  } finally {
    setup = undefined;
  }
}

async function prepareDemo() {
  const npm = process.env.npm_execpath;
  if (!npm) throw new Error("Start the demo with npm run demo:assessment.");
  await mkdir(project);
  const entries = [
    "app", "db", "lib", "ops", "types", "plan-boards", "public", "auth.ts", "auth.config.ts",
    "middleware.ts", "next.config.mjs", "package.json", "package-lock.json", "tsconfig.json",
  ];
  await Promise.all(entries.filter((entry) => existsSync(join(repo, entry)))
    .map((entry) => cp(join(repo, entry), join(project, entry), { recursive: true })));
  const dependencies = join(repo, "node_modules");
  if (existsSync(join(dependencies, "next", "dist", "bin", "next"))) {
    await symlink(dependencies, join(project, "node_modules"), "junction");
  } else {
    await runSetup([npm, "ci", "--no-audit", "--no-fund"], project);
  }
  await mkdir(toolsDir);
  await runSetup([npm, "install", "--prefix", toolsDir, "--no-save", "--no-package-lock",
    "--no-audit", "--no-fund", "--prefer-offline", "embedded-postgres@19.0.0-beta.20"], project);
  await runSetup([next, "build"], project);
  ({ encode } = await import(pathToFileURL(join(project, "node_modules", "next-auth", "jwt.js"))));
  const requireTool = createRequire(join(toolsDir, "package.json"));
  return (await import(pathToFileURL(requireTool.resolve("embedded-postgres")))).default;
}

function reply(res, status, contentType, body) {
  res.writeHead(status, { "Content-Type": contentType, "Cache-Control": "no-store" });
  res.end(body);
}
function json(res, status, data) {
  reply(res, status, "application/json; charset=utf-8", JSON.stringify(data));
}
async function listen(server) {
  server.listen(0, loopback);
  await once(server, "listening");
  return server.address().port;
}
async function pickPort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((finish) => probe.close(finish));
  return port;
}
function samplePdf(title, lines) {
  const text = (line) => line.replaceAll("(", "[").replaceAll(")", "]");
  const commands = ["BT", "/F1 20 Tf", "48 745 Td", `(${text(title)}) Tj`, "/F1 12 Tf", "28 TL"];
  for (const line of lines.flatMap((item) => item.match(/\S.{0,75}(?=\s|$)/g) ?? [item])) commands.push("T*", `(${text(line)}) Tj`);
  commands.push("ET");
  const stream = commands.join("\n") + "\n";
  const components = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = ["0000000000 65535 f "];
  components.forEach((content, index) => {
    offsets.push(String(Buffer.byteLength(pdf)).padStart(10, "0") + " 00000 n ");
    pdf += `${index + 1} 0 obj\n${content}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n${offsets.join("\n")}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf);
}
const work = [
  { title: "Write a release checklist", file: "release-checklist-brief.pdf", focus: "Identify the checks a developer should complete before releasing a small web change.", steps: ["Group checks into testing, accessibility, and rollback.", "Include at least one concrete example for each group."] },
  { title: "Review mobile navigation", file: "mobile-navigation-brief.pdf", focus: "Review a sample navigation flow from the perspective of a user on a narrow phone screen.", steps: ["List three things you would verify at a 375-pixel width.", "Explain how you would reproduce any issue you report."] },
  { title: "Draft a support handoff", file: "support-handoff-brief.pdf", focus: "Draft the short record a teammate needs to continue investigating a reported issue.", steps: ["Capture the symptoms, reproduction steps, and proposed next action.", "Keep the handoff to one page."] },
  { title: "Map the onboarding steps", file: "onboarding-brief.pdf", focus: "Map the steps a new team member takes to gain access and submit their first task.", steps: ["Name who owns each decision.", "Include one step that verifies access has actually changed."], owner: "submitted" },
  { title: "Triage a sample bug report", file: "bug-report-brief.pdf", focus: "Decide how to investigate a report that a button works on desktop and fails on mobile.", steps: ["Write reproduction steps and your expected result.", "Rank the likely causes and explain your first check."], owner: "approved" },
];

const storage = createServer(async (req, res) => {
  try {
    if (req.headers.origin === appUrl) {
      res.setHeader("Access-Control-Allow-Origin", appUrl);
      res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "content-type, cache-control");
    }
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    const url = new URL(req.url, "http://localhost");
    if (req.method === "DELETE" && url.pathname === "/storage/v1/object/assessment-materials") {
      if (req.headers.apikey !== storageKey || req.headers.authorization !== `Bearer ${storageKey}`) {
        return json(res, 403, { code: "InvalidJWT" });
      }
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      for (const key of JSON.parse(Buffer.concat(chunks)).prefixes) objects.delete(key);
      return json(res, 200, []);
    }
    const match = url.pathname.match(
      /^\/storage\/v1\/object\/(info|upload\/sign|authenticated)\/assessment-materials\/(.+)$/
    );
    if (!match) return json(res, 404, { code: "NoSuchKey" });
    const [, operation, key] = match;
    if (operation === "upload/sign" && req.method === "PUT") {
      const token = url.searchParams.get("token");
      if (!token || signedUploads.get(key) !== token) return json(res, 403, { code: "InvalidToken" });
      if (objects.has(key)) return json(res, 409, { code: "ResourceAlreadyExists" });
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 20 * 1024 * 1024) return json(res, 413, { code: "EntityTooLarge" });
        chunks.push(chunk);
      }
      objects.set(key, { bytes: Buffer.concat(chunks), type: req.headers["content-type"] });
      return json(res, 200, { Key: key });
    }
    if (req.headers.apikey !== storageKey || req.headers.authorization !== `Bearer ${storageKey}`) {
      return json(res, 403, { code: "InvalidJWT" });
    }
    if (operation === "upload/sign") {
      const token = randomUUID();
      signedUploads.set(key, token);
      return json(res, 200, { url: `/object/upload/sign/assessment-materials/${key}?token=${token}` });
    }
    const object = objects.get(key);
    if (!object) return json(res, 404, { code: "NoSuchKey" });
    if (operation === "info") return json(res, 200, { size: object.bytes.length, content_type: object.type });
    return reply(res, 200, object.type, object.bytes);
  } catch {
    if (!res.headersSent) json(res, 500, { code: "PreviewStorageError" });
    else res.destroy();
  }
});

const launcher = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (req.method === "POST" && url.pathname === "/stop" && url.searchParams.get("key") === stopKey) {
      reply(res, 200, "text/plain; charset=utf-8", "Local preview stopped. You can close these tabs.");
      setTimeout(() => stop(), 250);
      return;
    }
    const view = url.pathname.slice(1);
    if (req.method === "GET" && Object.hasOwn(identities, view) && encode && appUrl && !stopping) {
      const person = identities[view];
      const token = await encode({ secret, salt, token: {
        email: person.email, name: person.name, sub: person.subject, googleSubject: person.subject,
      } });
      res.writeHead(303, {
        "Location": appUrl + (view === "staff" ? "/assessments" : "/assessment"),
        "Set-Cookie": `${salt}=${token}; Path=/; HttpOnly; SameSite=Lax`,
        "Cache-Control": "no-store",
      });
      return res.end();
    }
    if (url.pathname !== "/") return reply(res, 404, "text/plain; charset=utf-8", "Local preview link not found.");
    reply(res, 200, "text/html; charset=utf-8", `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>iHelp Ops local preview</title><style>
      *{box-sizing:border-box}body{margin:0;background:#f5f5f7;color:#202124;font:16px/1.5 system-ui}
      main{max-width:720px;margin:7vh auto;padding:24px}h1{font-size:34px;margin:0 0 8px}p{color:#51545a}
      a{display:block;background:white;border:1px solid #dcdde0;border-radius:12px;padding:14px 18px;margin:10px 0;color:#0b534e;text-decoration:none}
      a:hover,a:focus-visible{border-color:#12736c}a span{display:block;color:#51545a}button{margin-top:24px;padding:9px 14px}
      </style><main><h1>Assessment workspace preview</h1><p>Choose a sample account. These sessions use the local demo database and sample data.</p>
      <a href="/candidate"><strong>Candidate who hasn’t started</strong><span>Alex Rivera · Browse materials, claim a task, and submit work.</span></a>
      <a href="/submitted"><strong>Candidate awaiting review</strong><span>Sam Chen · See a submitted assessment.</span></a>
      <a href="/approved"><strong>Candidate awaiting confirmation</strong><span>Jordan Lee · See what stays locked after assessment approval.</span></a>
      <a href="/staff"><strong>Staff assessment dashboard</strong><span>Morgan Patel · Invite, publish, review, and confirm candidates.</span></a>
      <form action="/stop?key=${stopKey}" method="post"><button type="submit">Stop local preview</button></form></main></html>`);
  } catch {
    if (!res.headersSent) reply(res, 500, "text/plain; charset=utf-8", "The local preview could not open this sample account.");
  }
});

async function seed(client) {
  await client.query("create role authenticated nologin");
  await client.query(`grant usage on schema public to authenticated;
    alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
    alter default privileges in schema public grant usage, select on sequences to authenticated`);
  for (const filename of [
    "schema.sql", "schema-people.sql", "schema-people-growth.sql", "schema-note-access.sql",
    "schema-leave-rls.sql", "schema-ledger-rls.sql", "schema-role-audit.sql", "schema-chat.sql",
    "schema-constraints.sql", "schema-assessment.sql", "schema-portal-improvements.sql",
  ]) await client.query(await readFile(join(project, "db", filename), "utf8"));
  const staff = identities.staff;
  const staffId = (await client.query(
    "insert into app_user (email, name, role, agent_tier, gh_login, google_identity_sub) values ($1,$2,'cto','full','demo-morgan',$3) returning id",
    [staff.email, staff.name, staff.subject],
  )).rows[0].id;
  const archivedChat = (await client.query(
    "insert into chat_thread (user_id, repo, issue_number, agent, archived_at) values ($1, 'assessment-fixture/board', 1, 'scribe', now()) returning id",
    [staffId],
  )).rows[0].id;
  await client.query(
    "insert into chat_message (thread_id, role, content) values ($1, 'user', 'What should we check before handing off this task?'), ($1, 'assistant', 'Summarize what changed and link the pull request and test results.')",
    [archivedChat],
  );
  for (let index = 1; index <= 21; index++) {
    const email = "candidate-" + String(index).padStart(2, "0") + "@example.test";
    await client.query(
      "insert into assessment_candidate (email, github_login, lead_id, invited_by, created_at) values ($1,$2,$3,$3,now() - interval '1 day')",
      [email, "demo-candidate-" + index, staffId],
    );
  }
  const ids = {};
  for (const view of ["candidate", "submitted", "approved"]) {
    const person = identities[view];
    ids[view] = (await client.query(
      "insert into assessment_candidate (email, github_login, lead_id, invited_by, google_identity_sub) values ($1,$2,$3,$3,$4) returning id",
      [person.email, person.subject, staffId, person.subject],
    )).rows[0].id;
  }
  for (const task of work) {
    const taskId = randomUUID();
    const materialId = randomUUID();
    const instructions = task.focus + "\n\n" + task.steps.join("\n") + "\n\nSubmit a GitHub pull request, repository, or shared document URL and an optional note.";
    await client.query("insert into assessment_task (id,title,instructions,created_by,published_at) values ($1,$2,$3,$4,now())",
      [taskId, task.title, instructions, staffId]);
    const bytes = samplePdf(task.title, [task.focus, ...task.steps, "Submit a link to your work when finished."]);
    await client.query("insert into assessment_attachment (id,task_id,position,filename,content_type,size_bytes) values ($1,$2,0,$3,'application/pdf',$4)",
      [materialId, taskId, task.file, bytes.length]);
    objects.set(`${taskId}/${materialId}`, { bytes, type: "application/pdf" });
    if (task.owner) {
      const candidateId = ids[task.owner];
      const attemptId = (await client.query(
        "insert into assessment_attempt (candidate_id,task_id,state) values ($1,$2,$3) returning id",
        [candidateId, taskId, task.owner],
      )).rows[0].id;
      await client.query("insert into assessment_event (attempt_id,actor_id,kind) values ($1,$2,'claimed')", [attemptId, candidateId]);
      await client.query("insert into assessment_event (attempt_id,actor_id,kind,work_url,note) values ($1,$2,'submitted',$3,$4)",
        [attemptId, candidateId, "https://example.com/sample-assessment", "This is sample submitted work for the local walkthrough."]);
      if (task.owner === "approved") {
        await client.query("insert into assessment_event (attempt_id,actor_id,kind,note) values ($1,$2,'approved',$3)",
          [attemptId, staffId, "Clear reproduction steps and a practical first check."]);
      }
    }
  }
}

async function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of [setup, app]) {
    if (child?.exitCode === null && child.signalCode === null && child.pid) {
      const exited = once(child, "exit");
      child.kill();
      await exited;
    }
  }
  for (const server of [storage, launcher]) {
    server.closeAllConnections();
    if (server.listening) await new Promise((finish) => server.close(finish));
  }
  if (clusterStarted) await cluster.stop();
  if (dirname(previewDir) === tempRoot && basename(previewDir).startsWith(tempPrefix)) {
    await rm(previewDir, { recursive: true, force: true, maxRetries: 5 });
  }
}
process.on("SIGINT", () => void stop());
process.on("SIGTERM", () => void stop());

try {
  console.log("Preparing the assessment demo. The first run may download local dependencies.");
  const EmbeddedPostgres = await prepareDemo();
  if (stopping) throw new Error("Demo stopped.");
  const port = await pickPort();
  const dbPort = await pickPort();
  appUrl = `http://${loopback}:${port}`;
  const storagePort = await listen(storage);
  launcherUrl = `http://${loopback}:${await listen(launcher)}`;
  const dbPassword = randomBytes(22).toString("hex");
  cluster = new EmbeddedPostgres({
    databaseDir: join(previewDir, "database"), user: "postgres", password: dbPassword, port: dbPort,
    persistent: true, autoRehydrateSymlinks: true,
    onLog: (message) => { if (/FATAL|PANIC/.test(String(message))) console.error(String(message).trim()); },
  });
  await cluster.initialise();
  await cluster.start();
  clusterStarted = true;
  const client = cluster.getPgClient();
  await client.connect();
  try { await seed(client); } finally { await client.end(); }

  const provider = pathToFileURL(join(project, "db", "assessment-provider-fixture.mjs")).href;
  app = spawn(process.execPath, ["--import", provider, next, "start", "--hostname", loopback, "--port", String(port)], {
    cwd: project, windowsHide: true, stdio: ["ignore", "inherit", "inherit"],
    env: {
      ...buildEnv, NODE_ENV: "production",
      AUTH_URL: appUrl, AUTH_TRUST_HOST: "true", AUTH_SECRET: secret, NEXTAUTH_SECRET: secret,
      AUTH_GOOGLE_ID: "assessment-preview", AUTH_GOOGLE_SECRET: "assessment-preview",
      DATABASE_URL: `postgres://postgres:${dbPassword}@127.0.0.1:${dbPort}/postgres`, DB_APP_ROLE: "authenticated",
      SUPABASE_URL: `http://127.0.0.1:${storagePort}`, SUPABASE_SERVICE_ROLE_KEY: storageKey,
      KV_REST_API_URL: "https://project-board-fixture.invalid", KV_REST_API_TOKEN: "local-project-boards",
      REPOS: "assessment-fixture/board", OPS_REPO: "assessment-fixture/board", GH_ORG: "",
      GH_DISPATCH_TOKEN: "assessment-preview-only", GH_WEBHOOK_SECRET: "assessment-preview-only",
      ANTHROPIC_API_KEY: "", RESEND_API_KEY: "", CRON_SECRET: "", AGENT_CALLBACK_SECRET: "",
      PLATFORM_URL: appUrl,
    },
  });
  let ready = false;
  for (let i = 0; i < 80 && !ready && app.exitCode === null; i++) {
    try { ready = (await fetch(appUrl + "/login", { signal: AbortSignal.timeout(1000) })).ok; }
    catch { await wait(250); }
  }
  if (!ready) throw new Error("The local app did not start.");

  async function checkView(view, title) {
    const login = await fetch(launcherUrl + "/" + view, { redirect: "manual" });
    const cookie = login.headers.get("set-cookie")?.split(";")[0];
    const page = await fetch(login.headers.get("location"), { headers: { cookie } });
    const html = await page.text();
    if (!page.ok || !html.includes(title)) throw new Error("Preview page failed: " + view);
    return { cookie, html };
  }
  const candidate = await checkView("candidate", work[0].title);
  await checkView("submitted", "Waiting for review");
  await checkView("approved", "Internship confirmation pending");
  await checkView("staff", "Internships to confirm");
  const redirect = await fetch(appUrl + "/team", { redirect: "manual", headers: { cookie: candidate.cookie } });
  if (new URL(redirect.headers.get("location"), appUrl).pathname !== "/assessment") {
    throw new Error("A sample candidate could open the team dashboard.");
  }
  const attachment = candidate.html.match(/\/api\/assessment\/attachments\/[\da-f-]{36}/)?.[0];
  const material = await fetch(appUrl + attachment, { headers: { cookie: candidate.cookie } });
  if (!material.ok || !(await material.text()).startsWith("%PDF-")) throw new Error("Sample file did not download.");

  console.log("Verified candidate, staff, submitted and approved views, plus private downloads.");
  console.log("Open the assessment demo at " + launcherUrl);
  console.log("Leave this terminal open during the demo. Use Stop local preview or Ctrl+C when finished.");
  app.once("exit", () => { if (!stopping) void stop(); });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  await stop();
}
