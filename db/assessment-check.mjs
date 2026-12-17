#!/usr/bin/env node
// Run against a migrated test database. Uses the production build and a local
// stand-in for Supabase Storage, so no assessment files reach a real bucket.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { encode } from "next-auth/jwt";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to a migrated test database for test:assessment.");
if (!existsSync(new URL("../.next/BUILD_ID", import.meta.url))) {
  throw new Error("Run npm run build before test:assessment.");
}

const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 3 });
const stamp = randomBytes(5).toString("hex");
const email = (name) => `assessment-${stamp}-${name}@example.com`;
const login = (name) => `assessment-${stamp}-${name}`;
const salt = "authjs.session-token";
const secret = randomBytes(32).toString("hex");
const testKey = randomBytes(24).toString("hex");
const subject = (name) => "assessment-google-" + email(name);
const prefix = `assessment-${stamp}-%@example.com`;
const taskIds = Array.from({ length: 10 }, () => randomUUID());
const fixture = Buffer.from("%PDF-1.4\nAssessment briefing\n");
const objects = new Map();
const signedUploads = new Map();
let storageFault = false;

function json(response, status, data) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(data));
}

const storage = createServer(async (req, res) => {
  try {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, PUT, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type, cache-control");
    if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
    const url = new URL(req.url, "http://localhost");
    if (req.method === "DELETE" && url.pathname === "/storage/v1/object/assessment-materials") {
      if (req.headers.apikey !== testKey) return json(res, 403, { error: "Invalid server key" });
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const { prefixes } = JSON.parse(Buffer.concat(chunks));
      for (const key of prefixes) objects.delete(key);
      return json(res, 200, []);
    }
    const match = url.pathname.match(
      /^\/storage\/v1\/object\/(info|upload\/sign|authenticated)\/assessment-materials\/(.+)$/
    );
    if (!match) return json(res, 404, { error: "NoSuchKey" });
    const [, operation, key] = match;
    const supplied = url.searchParams.get("token");
    if (operation === "upload/sign" && req.method === "PUT") {
      if (signedUploads.get(key) !== supplied || !supplied) return json(res, 403, { error: "Invalid upload" });
      if (objects.has(key)) return json(res, 409, { error: "Object already exists" });
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      objects.set(key, { bytes: Buffer.concat(chunks), type: req.headers["content-type"] });
      return json(res, 200, { Key: key });
    }
    if (req.headers.apikey !== testKey || req.headers.authorization !== `Bearer ${testKey}`) {
      return json(res, 403, { error: "Invalid server key" });
    }
    if (operation === "info") {
      if (storageFault) return json(res, 404, { code: "TenantNotFound" });
      const object = objects.get(key);
      return object ? json(res, 200, { size: object.bytes.length, content_type: object.type })
        : json(res, 404, { error: "NoSuchKey" });
    }
    if (operation === "authenticated") {
      const object = objects.get(key);
      if (!object) return json(res, 404, { code: "NoSuchKey" });
      res.writeHead(200, { "content-type": object.type });
      return res.end(object.bytes);
    }
    const token = randomUUID();
    const signed = `/object/${operation}/assessment-materials/${key}?token=${token}`;
    signedUploads.set(key, token);
    return json(res, 200, { url: signed });
  } catch {
    json(res, 500, { error: "test file store failed" });
  }
});

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}

async function openPort() {
  const probe = createServer();
  const port = await listen(probe);
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function cookie(name) {
  const googleSubject = /^candidate/.test(name) ? subject(name) : undefined;
  const token = await encode({ token: { email: email(name), sub: randomUUID(), googleSubject }, salt, secret });
  return `${salt}=${token}`;
}

async function googleSignIn(name, verified = true, providerSubject = subject(name), { brokenPkce = false, previousCookie = "" } = {}) {
  const cookies = new Map();
  for (const pair of previousCookie.split("; ").filter(Boolean)) {
    const equals = pair.indexOf("=");
    cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
  }
  function capture(response) {
    for (const header of response.headers.getSetCookie()) {
      const [pair] = header.split(";");
      const equals = pair.indexOf("=");
      cookies.set(pair.slice(0, equals), pair.slice(equals + 1));
    }
    return response;
  }
  function cookieHeader() {
    return [...cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
  const csrfResponse = capture(await request("/api/auth/csrf"));
  const csrfToken = (await csrfResponse.json()).csrfToken;
  const start = capture(await fetch(base + "/api/auth/signin/google", {
    method: "POST", redirect: "manual",
    headers: { cookie: cookieHeader(), "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ csrfToken, callbackUrl: "/" }),
  }));
  const authorizer = new URL(start.headers.get("location"), base);
  assert.equal(authorizer.origin, "https://accounts.google.com");
  if (brokenPkce) cookies.set("authjs.pkce.code_verifier", "invalid-fixture");
  const query = new URLSearchParams({ code: Buffer.from(JSON.stringify({
    email: email(name), email_verified: verified, sub: providerSubject,
  })).toString("base64url") });
  if (authorizer.searchParams.has("state")) query.set("state", authorizer.searchParams.get("state"));
  const result = capture(await fetch(`${base}/api/auth/callback/google?${query}`, {
    redirect: "manual", headers: { cookie: cookieHeader() },
  }));
  const final = new URL(result.headers.get("location"), base);
  return { final, cookie: cookieHeader(), setCookies: result.headers.getSetCookie() };
}

let app;
let appOutput = "";
let base;
let checkCount = 0;
const ok = (description) => { checkCount++; console.log("ok - " + description); };

async function request(path, name, data, headers = {}, method = data === undefined ? "GET" : "POST") {
  if (name) headers.cookie = await cookie(name);
  if (data !== undefined) headers["content-type"] = "application/json";
  return fetch(base + path, {
    redirect: "manual", headers,
    method,
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(25000),
  });
}

async function action(name, data, expected = 200) {
  const res = await request("/api/assessment", name, data);
  const result = await res.json().catch(() => ({}));
  assert.equal(res.status, expected, `${data.action}: ${result.error ?? res.status}`);
  return result;
}

async function publish(title, taskId, candidate) {
  const draft = await action("lead", {
    action: "prepareTask", taskId, title, instructions: "Read the briefing before submitting a work link.",
    files: [{ name: "brief.pdf", size: fixture.length }],
  });
  const [file] = await sql`select id from assessment_attachment where task_id = ${taskId}`;
  assert.equal((await request(`/api/assessment/attachments/${file.id}`, candidate)).status, 404);
  await action("lead", { action: "publishTask", taskId }, 409);
  assert.equal(draft.uploads.length, 1);
  const { url, contentType } = draft.uploads[0];
  const upload = await fetch(url, { method: "PUT", body: fixture, headers: { "content-type": contentType } });
  assert.equal(upload.status, 200);
  await action("lead", { action: "publishTask", taskId });
  return file.id;
}

try {
  const storagePort = await listen(storage);
  const port = await openPort();
  base = `http://127.0.0.1:${port}`;
  for (const [name, role] of [["lead", "lead"], ["otherlead", "lead"], ["cto", "cto"], ["member", "member"]]) {
    await sql`insert into app_user (email, name, role, gh_login)
      values (${email(name)}, ${name}, ${role}, ${name === "cto" ? login("cto") : null})`;
  }
  const next = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
  const providerFixture = new URL("../db/assessment-provider-fixture.mjs", import.meta.url).href;
  app = spawn(process.execPath, ["--import", providerFixture, next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: {
      ...process.env, AUTH_SECRET: secret, AUTH_URL: base, AUTH_TRUST_HOST: "true",
      AUTH_GOOGLE_ID: "assessment-test", AUTH_GOOGLE_SECRET: "assessment-test",
      REPOS: "assessment-fixture/board", GH_DISPATCH_TOKEN: "assessment-test-github",
      GH_WEBHOOK_SECRET: "assessment-test-webhook", AGENT_CALLBACK_SECRET: testKey, ANTHROPIC_API_KEY: "local-fixture-only",
      SUPABASE_URL: `http://127.0.0.1:${storagePort}`, SUPABASE_SERVICE_ROLE_KEY: testKey,
      KV_REST_API_URL: "https://project-board-fixture.invalid", KV_REST_API_TOKEN: "local-project-boards",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  app.on("error", (error) => { appOutput += error.message; });
  for (const stream of [app.stdout, app.stderr]) {
    stream.on("data", (data) => { appOutput = (appOutput + data.toString()).slice(-13000); });
  }
  let ready = false;
  for (let i = 0; i < 75 && !ready && app.exitCode === null; i++) {
    try {
      ready = (await fetch(base + "/login", { signal: AbortSignal.timeout(1000) })).ok;
    } catch {
      await delay(250);
    }
  }
  assert.ok(ready, "Next.js did not start");
  const health = await fetch(base + "/api/health");
  assert.equal(health.status, 200);
  assert.equal((await health.json()).checks.database.ok, true);
  // Allow one account lookup per request. A second lookup simulates the
  // intermittent failure after middleware already accepted the same session.
  await sql.unsafe(`
    create sequence portal_fixture_lookup;
    create sequence portal_fixture_mode;
    alter table app_user rename to portal_fixture_users;
    create function portal_fixture_once(text) returns boolean language plpgsql volatile as $$
    begin
      if $1 like '%-cto@example.com' then
        if (select last_value from portal_fixture_mode) in (2, 4) then
          if nextval('portal_fixture_lookup') = 1 then
            if (select last_value from portal_fixture_mode) = 4 then
              perform pg_sleep(7.3);
            else
              perform pg_sleep(5.3);
            end if;
          end if;
        elsif (select last_value from portal_fixture_mode) = 3 then
          if nextval('portal_fixture_lookup') = 1 then
            raise exception 'fixture first connection ended' using errcode = '08006';
          end if;
        elsif nextval('portal_fixture_lookup') > 1 then
          raise exception 'fixture account lookup unavailable' using errcode = '08006';
        end if;
      end if;
      return true;
    end
    $$;
    create view app_user as select * from portal_fixture_users where portal_fixture_once(email);
  `);
  try {
    await sql`select setval('portal_fixture_mode', 2), setval('portal_fixture_lookup', 1, false)`;
    async function assertTeamLoads(message) {
      const result = await request("/team", "cto");
      const content = await result.text();
      assert.equal(result.status, 200, message);
      assert.match(content, /<h1>Team<\/h1>/, message);
    }
    await assertTeamLoads("A slow account lookup must not send an active CTO to Google sign-in");
    await sql`select setval('portal_fixture_mode', 3), setval('portal_fixture_lookup', 1, false)`;
    await assertTeamLoads("A first connection failure must recover when the next account lookup succeeds");
    await sql`select setval('portal_fixture_mode', 4), setval('portal_fixture_lookup', 1, false)`;
    await assertTeamLoads("A timed-out account lookup recovers on a fresh database connection");
    await sql`select setval('portal_fixture_mode', 1), setval('portal_fixture_lookup', 1, false)`;
    const newTask = await request("/new", "cto");
    const html = await newTask.text();
    assert.equal(newTask.status, 200);
    assert.match(html, /id="title"/, "A linked CTO must reach the New task form");
    assert.match(html, /href="\/assessments"/);
    await sql`select setval('portal_fixture_lookup', 1, false)`;
    const board = await request("/", "cto");
    assert.equal(board.status, 200);
    assert.match(await board.text(), /href="\/assessments"/);
    await sql`select setval('portal_fixture_lookup', 1, false)`;
    const tasks = await request("/api/tasks", "cto");
    assert.equal(tasks.status, 200);
    assert.match(tasks.headers.get("set-cookie") ?? "", /authjs\.session-token=/, "Active API requests renew the sign-in cookie");
    const failed = await request("/me", "cto");
    assert.equal(new URL(failed.headers.get("location"), base).search, "?error=AccountCheck");
    assert.equal((await request("/api/tasks", "cto")).status, 503);
    await sql`select setval('portal_fixture_lookup', 1, false)`;
    const assessment = await request("/api/assessment", "cto", { action: "unknown" });
    assert.equal(assessment.status, 400, "A single lookup should reach assessment input validation");
  } finally {
    await sql.unsafe(`
      drop view app_user;
      alter table portal_fixture_users rename to app_user;
      drop function portal_fixture_once(text);
      drop sequence portal_fixture_lookup;
      drop sequence portal_fixture_mode;
    `);
  }
  ok("a signed-in CTO retains their GitHub identity and Assessments navigation with one account lookup");
  const retryPage = await (await request("/login?error=AccountCheck")).text();
  assert.match(retryPage, /Retry the portal/);
  assert.match(retryPage, /Sign in with Google again/);
  assert.match(await (await request("/login?error=AccountCheck&returnTo=%2Fteam")).text(), /href="\/team">Retry the portal/);
  const profile = await request("/me", "cto");
  assert.equal(profile.status, 200);
  assert.match(await profile.text(), /href="\/assessments"/);
  await sql.begin(async (tx) => {
    await tx`lock table leave_request in access exclusive mode`;
    const slowTeam = await request("/team", "cto");
    assert.equal(slowTeam.status, 200);
    const html = await slowTeam.text();
    assert.match(html, /Team took too long to load/);
    assert.doesNotMatch(html, /Sign-in is unavailable/);
  });
  ok("a blocked Team data read returns a retry message without sending a signed-in user to Google");
  assert.equal((await request("/", "member")).status, 200);
  assert.equal((await request("/api/tasks", "candidate1")).status, 401);
  await action("lead", { action: "preapprove", email: email("newmember") }, 403);
  await action("cto", { action: "preapprove", email: email("newmember") });
  assert.equal((await request("/", "newmember")).status, 200);
  const failedGoogle = await googleSignIn("newmember", true, subject("newmember"), { brokenPkce: true });
  assert.equal(failedGoogle.final.searchParams.get("error"), "SignInRestart", "An invalid Google challenge must offer a clean sign-in restart");
  assert.equal(failedGoogle.setCookies.length, 0, "A failed callback must leave a newer attempt's cookies alone");
  const approvedSignIn = await googleSignIn("newmember", true, subject("newmember"), { previousCookie: failedGoogle.cookie });
  assert.equal(approvedSignIn.final.pathname, "/");
  const accountTasks = await fetch(base + "/api/tasks", { headers: { cookie: approvedSignIn.cookie } });
  assert.equal(accountTasks.status, 200);
  const issuedCookie = accountTasks.headers.getSetCookie()
    .find((value) => value.startsWith(salt + "="))?.split(";")[0];
  assert.ok(issuedCookie, "A signed-in account should get a refreshed cookie from a protected route");
  const signedInProfile = await fetch(base + "/me", { headers: { cookie: issuedCookie }, redirect: "manual" });
  assert.equal(signedInProfile.status, 200, "The refreshed session cookie should work on the profile page");
  ok("active members keep access, and pre-approval is required for new members");

  for (const name of ["candidate1", "candidate2"]) {
    await action("lead", { action: "invite", email: email(name).toUpperCase(), githubLogin: login(name) });
    assert.equal((await googleSignIn(name, false)).final.searchParams.get("error"), "AccessDenied");
    const signedIn = await googleSignIn(name);
    assert.equal(signedIn.final.pathname, "/");
    const firstVisit = await fetch(base + "/", { headers: { cookie: signedIn.cookie }, redirect: "manual" });
    assert.equal(new URL(firstVisit.headers.get("location"), base).pathname, "/assessment");
    for (const page of ["/new", "/me", "/team", "/assessments", "/mitra", "/sentinel", "/spatialcast"]) {
      const restricted = await fetch(base + page, { headers: { cookie: signedIn.cookie }, redirect: "manual" });
      assert.equal(new URL(restricted.headers.get("location"), base).pathname, "/assessment");
    }
    assert.equal((await fetch(base + "/api/tasks", { headers: { cookie: signedIn.cookie } })).status, 403);
    for (const project of ["mitra", "sentinel", "spatialcast"]) {
      for (const endpoint of ["board", "live", "start"]) {
        assert.equal((await fetch(`${base}/api/boards/${project}/${endpoint}`, { headers: { cookie: signedIn.cookie } })).status, 403);
      }
      for (const endpoint of ["board", "start", "start-many"]) {
        assert.equal((await fetch(`${base}/api/boards/${project}/${endpoint}`, { method: "POST", headers: { cookie: signedIn.cookie, "Content-Type": "application/json" }, body: "{}" })).status, 403);
      }
    }
    assert.equal((await googleSignIn(name, true, subject("reassigned"))).final.searchParams.get("error"), "AccessDenied");
  }
  const reservedLogin = await request("/api/admin/people", "cto", {
    email: email("unrelated-account"), githubLogin: login("candidate1"), role: "member",
  });
  assert.equal(reservedLogin.status, 409, "An active candidate's GitHub username remains reserved until confirmation");
  const [memberAccount] = await sql`select id from app_user where email = ${email("member")}`;
  const reservedEdit = await request(`/api/admin/people/${memberAccount.id}`, "cto", {
    gh_login: login("candidate1"),
  });
  assert.equal(reservedEdit.status, 409, "An existing member cannot be assigned an active candidate's GitHub username");
  assert.equal((await googleSignIn("unknown")).final.searchParams.get("error"), "AccessDenied");
  const [directory] = await sql`select count(*)::int as n from app_user where email in (${email("candidate1")}, ${email("candidate2")})`;
  assert.equal(directory.n, 0);
  const [candidate1] = await sql`select id from assessment_candidate where email = ${email("candidate1")}`;
  const directorySize = await sql.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${candidate1.id}, true), set_config('app.user_role', 'assessment_candidate', true)`;
    await tx`set local role authenticated`;
    const [count] = await tx`select count(*)::int as n from app_user`;
    return count.n;
  });
  assert.equal(directorySize, 0);
  const candidatePage = await request("/assessment", "candidate1");
  assert.match(await candidatePage.text(), /Assessment workspace/);
  for (const path of ["/", "/team", "/assessments", "/admin", "/new"]) {
    const res = await request(path, "candidate1");
    assert.equal(res.status, 307, path);
    assert.equal(new URL(res.headers.get("location"), base).pathname, "/assessment");
  }
  assert.equal((await request("/api/tasks", "candidate1")).status, 403);
  await action("candidate1", { action: "invite", email: email("blocked"), githubLogin: login("blocked") }, 403);
  assert.doesNotMatch(await (await request("/assessments", "otherlead")).text(), new RegExp(email("candidate1")));
  ok("candidate sessions stay in the assessment workspace and staff reads respect lead assignment");

  const file = await publish("Exclusive briefing", taskIds[0], "candidate1");
  await publish("Second briefing", taskIds[1], "candidate1");
  const staffResponse = await request("/assessments", "lead");
  const staffPolicy = staffResponse.headers.get("content-security-policy");
  assert.ok(staffPolicy?.includes(`connect-src 'self' http://127.0.0.1:${storagePort};`));
  assert.equal(staffPolicy.split("connect-src").length, 2);
  const candidatePolicy = (await request("/assessment", "candidate1")).headers.get("content-security-policy");
  assert.ok(candidatePolicy?.includes("connect-src 'self';"));
  const staffPage = await staffResponse.text();
  assert.match(staffPage, /Open a candidate to see their work/);
  assert.doesNotMatch(staffPage, /Exclusive briefing|name="githubLogin"/);
  const tasksPath = "/assessments?section=tasks";
  const rsc = (name) => request(tasksPath, name, undefined, { rsc: "1" });
  const staffTab = await rsc("lead");
  assert.match(staffTab.headers.get("content-type") ?? "", /text\/x-component/);
  assert.match(await staffTab.text(), /Exclusive briefing/);
  for (const [name, destination] of [[undefined, "/login"], ["candidate1", "/assessment"]]) {
    const response = await rsc(name);
    const body = await response.text();
    const redirectedTo = response.headers.get("location");
    if (redirectedTo) assert.equal(redirectedTo, destination);
    else assert.ok(body.includes(`NEXT_REDIRECT;replace;${destination};`), "Expected the tab to redirect");
    assert.doesNotMatch(body, /Exclusive briefing/);
  }
  const unprivilegedTab = await (await rsc("member")).text();
  assert.match(unprivilegedTab, /Assessments are available to leads/);
  assert.doesNotMatch(unprivilegedTab, /Exclusive briefing/);
  const taskList = await (await request("/assessments?section=tasks", "lead")).text();
  assert.match(taskList, /Exclusive briefing/);
  assert.doesNotMatch(taskList, new RegExp(file));
  const taskPage = await (await request("/assessments?section=tasks&task=" + taskIds[0], "lead")).text();
  assert.match(taskPage, new RegExp(file));
  assert.equal((await request(`/api/assessment/attachments/${file}`, "lead")).status, 200);
  const download = await request(`/api/assessment/attachments/${file}`, "candidate1");
  assert.equal(download.status, 200);
  assert.equal(download.headers.get("location"), null);
  assert.match(download.headers.get("content-disposition"), /brief\.pdf/);
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), fixture);
  const invalidDocument = Buffer.from("Plain text with a PDF filename");
  const draft = await action("lead", {
    action: "prepareTask", taskId: taskIds[2], title: "Invalid briefing", instructions: "Private draft",
    files: [{ name: "not-a-pdf.pdf", size: invalidDocument.length }],
  });
  const invalidUpload = await fetch(draft.uploads[0].url, {
    method: "PUT", body: invalidDocument, headers: { "content-type": draft.uploads[0].contentType },
  });
  assert.equal(invalidUpload.status, 200);
  storageFault = true;
  try {
    await action("lead", { action: "publishTask", taskId: taskIds[2] }, 503);
  } finally {
    storageFault = false;
  }
  await action("lead", { action: "publishTask", taskId: taskIds[2] }, 422);
  assert.doesNotMatch(await (await request("/assessment", "candidate1")).text(), /Invalid briefing/);
  ok("drafts stay private and an available card’s private attachment can be downloaded");

  const contenders = ["candidate1", "candidate2"];
  const claims = await Promise.all(contenders.map((name) => request("/api/assessment", name, { action: "claim", taskId: taskIds[0] })));
  assert.deepEqual(claims.map((res) => res.status).sort(), [200, 409]);
  const winner = contenders[claims.findIndex((res) => res.status === 200)];
  const other = contenders.find((name) => name !== winner);
  const [first] = await sql`select id, candidate_id from assessment_attempt where task_id = ${taskIds[0]} and state <> 'released'`;
  const [claimEvent] = await sql`
    delete from assessment_event where attempt_id = ${first.id} and kind = 'claimed' returning created_at`;
  assert.ok(claimEvent, "Claiming an assessment should record the claim event.");
  try {
    const incomplete = await (await request("/assessment", winner)).text();
    assert.ok(incomplete.includes("Your current assessment could not be loaded"), "A claim with missing history should show an error.");
    assert.ok(!incomplete.includes('name="workUrl"'), "A claim with missing history should hide the submission form.");
  } finally {
    await sql`
      insert into assessment_event (attempt_id, actor_id, kind, created_at)
      values (${first.id}, ${first.candidate_id}, 'claimed', ${claimEvent.created_at})`;
  }
  assert.equal((await request(`/api/assessment/attachments/${file}`, winner)).status, 200);
  assert.equal((await request(`/api/assessment/attachments/${file}`, other)).status, 404);
  const taskDetail = "/assessments?section=tasks&task=" + taskIds[0];
  const assignedLeadTask = await (await request(taskDetail, "lead")).text();
  assert.match(assignedLeadTask, /Claimed by/);
  assert.ok(assignedLeadTask.includes(email(winner)));
  const otherLeadTask = await (await request(taskDetail, "otherlead")).text();
  assert.doesNotMatch(otherLeadTask, /Claimed by/);
  assert.ok(!otherLeadTask.includes(email(winner)));
  await action(winner, { action: "claim", taskId: taskIds[1] }, 409);
  assert.match(await (await request("/assessment", winner)).text(), /Second briefing/);
  await action("otherlead", { action: "release", attemptId: first.id }, 404);
  await action("lead", { action: "release", attemptId: first.id });
  assert.match(await (await request("/assessment", winner)).text(), /Assessment history/);
  const releasedDetail = await (await request("/assessments?candidate=" + first.candidate_id, "lead")).text();
  assert.match(releasedDetail, /Assessment history/);
  assert.match(releasedDetail, /Task released/);
  await action(other, { action: "claim", taskId: taskIds[0] });
  const [second] = await sql`select id, candidate_id from assessment_attempt where task_id = ${taskIds[0]} and state <> 'released'`;
  assert.notEqual(second.id, first.id);
  await action(winner, { action: "submit", attemptId: second.id, workUrl: "https://example.com/other" }, 404);
  ok("concurrent claims are exclusive and only authorized staff can release a task");

  await action(other, { action: "submit", attemptId: second.id, workUrl: "javascript:alert(1)" }, 400);
  await action(other, { action: "submit", attemptId: second.id, workUrl: "https://example.com/work", note: "First submission" });
  const submitted = async () => (await sql`select id::text from assessment_event
    where attempt_id = ${second.id} and kind = 'submitted' order by assessment_event.id desc limit 1`)[0].id;
  // Exercise numeric ordering across a digit boundary without changing the shared identity sequence.
  const suffix = BigInt("0x" + stamp).toString().padStart(17, "0");
  const firstSubmissionId = "9" + suffix;
  const revisedSubmissionId = "10" + suffix;
  async function setSubmissionId(url, id) {
    await sql`
      with previous as (
        delete from assessment_event where attempt_id = ${second.id} and work_url = ${url}
        returning attempt_id, actor_id, kind, note, work_url, created_at
      )
      insert into assessment_event (id, attempt_id, actor_id, kind, note, work_url, created_at)
      overriding system value
      select ${id}::bigint, attempt_id, actor_id, kind, note, work_url, created_at from previous`;
  }
  await setSubmissionId("https://example.com/work", firstSubmissionId);
  const reviewQueue = await (await request("/assessments?filter=submitted", "lead")).text();
  assert.match(reviewQueue, new RegExp(email(other)));
  assert.doesNotMatch(reviewQueue, new RegExp(email(winner)));
  const deniedDetail = await (await request("/assessments?candidate=" + second.candidate_id, "otherlead")).text();
  assert.match(deniedDetail, /Candidate unavailable/);
  assert.doesNotMatch(deniedDetail, /First submission/);
  const review = { action: "review", attemptId: second.id, submissionId: firstSubmissionId };
  const confirm = { action: "confirm", candidateId: second.candidate_id, githubChecked: true, githubLogin: login(other) };
  await action("otherlead", { ...review, decision: "approved" }, 404);
  await action("lead", confirm, 409);
  await action("lead", { ...review, decision: "changes_requested", note: "Please add sources." });
  assert.match(await (await request("/assessment", other)).text(), /Please add sources/);
  await action(other, { action: "submit", attemptId: second.id, workUrl: "https://example.com/work-v2" });
  await setSubmissionId("https://example.com/work-v2", revisedSubmissionId);
  assert.equal(await submitted(), revisedSubmissionId);
  await action("lead", { ...review, decision: "approved" }, 409);
  const revisedDetail = await (await request("/assessments?candidate=" + second.candidate_id, "lead")).text();
  assert.ok(revisedDetail.includes('href="https://example.com/work-v2"'), "staff can open the latest submission across an event ID digit boundary");
  await action("lead", { ...review, decision: "approved", submissionId: revisedSubmissionId });
  const confirmations = await (await request("/assessments?filter=approved", "lead")).text();
  assert.match(confirmations, new RegExp(email(other)));
  assert.doesNotMatch(confirmations, /I verified the GitHub username/);
  const candidateDetail = await (await request("/assessments?candidate=" + second.candidate_id, "lead")).text();
  assert.match(candidateDetail, /I verified the GitHub username/);
  assert.match(candidateDetail, /Open submission/);
  const pendingConfirmation = await request("/", other);
  assert.equal(new URL(pendingConfirmation.headers.get("location"), base).pathname, "/assessment");
  assert.match(await (await request("/assessment", other)).text(), /Internship confirmation pending/);
  const liveCookie = await cookie(other);
  await action("lead", { action: "updateGitHub", candidateId: second.candidate_id, githubLogin: login("confirmed") });
  await action("otherlead", confirm, 403);
  await action(other, confirm, 403);
  await action("lead", { action: "confirm", candidateId: second.candidate_id }, 400);
  await action("lead", confirm, 409);
  await action("lead", { ...confirm, githubLogin: login("confirmed") });
  const confirmed = await fetch(base + "/api/auth/session", { headers: { cookie: liveCookie } });
  const session = await confirmed.json();
  assert.equal(session.user.access, "dashboard");
  assert.equal(session.user.role, "member");
  assert.equal(session.user.tier, "week1");
  assert.equal(session.user.login, login("confirmed"));
  assert.equal((await fetch(base + "/", { headers: { cookie: liveCookie }, redirect: "manual" })).status, 200);
  const board = await fetch(base + "/api/tasks", { headers: { cookie: liveCookie } });
  assert.equal(board.status, 200);
  const boardTasks = (await board.json()).tasks;
  assert.equal(boardTasks[0]?.title, "Standard dashboard task fixture");
  assert.ok(boardTasks.some((task) => task.title === "Issue on second page"));
  const ownHistory = await fetch(base + "/assessment", { headers: { cookie: liveCookie }, redirect: "manual" });
  assert.match(await ownHistory.text(), /Please add sources/);
  ok("changes can be requested and resubmitted, and only confirmation unlocks the same session");

  const [withdrawal] = await sql`select id from assessment_candidate where email = ${email(winner)}`;
  await action(winner, { action: "claim", taskId: taskIds[1] });
  const closedCookie = await cookie(winner);
  await action("lead", { action: "close", candidateId: withdrawal.id, decision: "declined", outcomeShared: true });
  const closed = await fetch(base + "/assessment", { headers: { cookie: closedCookie }, redirect: "manual" });
  assert.equal(new URL(closed.headers.get("location"), base).pathname, "/login");
  assert.equal((await fetch(base + "/api/assessment/attachments/" + file, { headers: { cookie: closedCookie } })).status, 401);
  assert.equal((await googleSignIn(winner)).final.searchParams.get("error"), "AccessDenied");
  const [released] = await sql`select state from assessment_attempt where task_id = ${taskIds[1]}`;
  assert.equal(released.state, "released");
  ok("closing a candidacy ends existing session access and releases unfinished work");

  const [inviter] = await sql`select id from app_user where email = ${email("lead")}`;
  for (let index = 1; index <= 24; index++) {
    await sql`insert into assessment_candidate (email, github_login, lead_id, invited_by)
      values (${email("roster-" + index)}, ${login("roster-" + index)}, ${inviter.id}, ${inviter.id})`;
  }
  const firstPage = await (await request("/assessments", "lead")).text();
  assert.match(firstPage.replaceAll("<!-- -->", ""), /1–12 of 26/);
  const secondPage = await (await request("/assessments?page=2", "lead")).text();
  assert.match(secondPage.replaceAll("<!-- -->", ""), /13–24 of 26/);
  const searched = await (await request("/assessments?q=roster-13%40", "lead")).text();
  assert.match(searched, new RegExp(email("roster-13")));
  assert.doesNotMatch(searched, new RegExp(email("roster-14")));
  ok("staff can search and page through a larger roster without opening every action form");

  const corrected = { action: "invite", email: email("candidate-typo"), githubLogin: login("corr") };
  await action("lead", corrected);
  await action("lead", { ...corrected, email: email("candidate-duplicate") }, 409);
  const [record] = await sql`select id from assessment_candidate where email = ${corrected.email}`;
  const [reviewer] = await sql`select id from app_user where email = ${email("otherlead")}`;
  await action("lead", { action: "reassignReviewer", candidateId: record.id, leadId: reviewer.id }, 403);
  await action("cto", { action: "reassignReviewer", candidateId: record.id, leadId: reviewer.id });
  await action("otherlead", { action: "correctEmail", candidateId: record.id, email: email("candidate-corrected") });
  assert.equal((await googleSignIn("candidate-typo")).final.searchParams.get("error"), "AccessDenied");
  await googleSignIn("candidate-corrected");
  await action("otherlead", { action: "correctEmail", candidateId: record.id, email: email("candidate-another") }, 409);
  await action("otherlead", { action: "close", candidateId: record.id, decision: "withdrawn", outcomeShared: true });
  await action("otherlead", { action: "reopenInvitation", candidateId: record.id });
  assert.equal((await request("/assessment", "candidate-corrected")).status, 200);
  ok("reviewer reassignment is scoped, email corrections require an unbound identity, and eligible invitations can reopen");

  const editableId = taskIds[3];
  await publish("Editable briefing", editableId, "candidate-corrected");
  const revision = { action: "prepareTask", taskId: taskIds[4], replacesTaskId: editableId,
    title: "Revised briefing", instructions: "Read the revised instructions.", files: [] };
  await action("otherlead", revision, 404);
  await action("lead", revision);
  await action("lead", { action: "publishTask", taskId: taskIds[4] });
  await action("lead", { action: "publishTask", taskId: taskIds[4] });
  const replacement = await action("lead", { ...revision, taskId: taskIds[6],
    files: [{ name: "updated-brief.pdf", size: fixture.length }] });
  const nextFile = replacement.uploads[0];
  assert.equal((await fetch(nextFile.url, { method: "PUT", body: fixture,
    headers: { "content-type": nextFile.contentType } })).status, 200);
  await action("lead", { action: "publishTask", taskId: taskIds[6] });
  const [revisedFile] = await sql`select id from assessment_attachment where task_id = ${editableId}`;
  assert.equal((await request("/api/assessment/attachments/" + revisedFile.id, "candidate-corrected")).status, 200);
  const revisedPage = await (await request("/assessment", "candidate-corrected")).text();
  assert.match(revisedPage, /Revised briefing/);
  assert.match(revisedPage, /updated-brief.pdf/);
  await action("candidate-corrected", { action: "claim", taskId: editableId });
  assert.match(await (await request(`/assessments?section=tasks&task=${editableId}`, "lead")).text(), /Edit task/);
  await action("lead", { ...revision, taskId: taskIds[5], title: "Outdated revision" });
  await action("lead", { ...revision, taskId: taskIds[8], title: "Revised after claim", instructions: "Extra guidance for active work." });
  await action("lead", { action: "publishTask", taskId: taskIds[8] });
  await action("lead", { action: "publishTask", taskId: taskIds[5] }, 409);
  const [originalBrief] = await sql`select b.briefing_id, f.id as file_id
    from assessment_original_briefing b join assessment_attempt a on a.id = b.attempt_id
    join assessment_attachment f on f.task_id = b.briefing_id where a.task_id = ${editableId}`;
  const updated = await (await request("/assessment", "candidate-corrected")).text();
  assert.match(updated, /Revised after claim/);
  assert.match(updated, /Extra guidance for active work/);
  assert.match(updated, /Original briefing/);
  assert.match(updated, /Read the revised instructions/);
  assert.equal((await request("/api/assessment/attachments/" + originalBrief.file_id, "candidate-corrected")).status, 200);
  assert.equal((await request("/api/assessment/attachments/" + originalBrief.file_id, "otherlead")).status, 200);
  assert.equal((await request("/api/assessment/attachments/" + originalBrief.file_id, "member")).status, 403);
  const secondEdit = await action("lead", { ...revision, taskId: taskIds[9], title: "Revised after claim",
    files: [{ name: "latest-brief.pdf", size: fixture.length }] });
  const latestFile = secondEdit.uploads[0];
  assert.equal((await fetch(latestFile.url, { method: "PUT", body: fixture,
    headers: { "content-type": latestFile.contentType } })).status, 200);
  await action("lead", { action: "publishTask", taskId: taskIds[9] });
  assert.equal((await request("/api/assessment/attachments/" + originalBrief.file_id, "candidate-corrected")).status, 200);
  ok("staff can edit claimed tasks, and the original briefing and files remain available to the candidate and reviewer");
  await action("otherlead", { action: "archiveTask", taskId: editableId }, 404);
  await action("lead", { action: "archiveTask", taskId: editableId });
  assert.match(await (await request("/assessment", "candidate-corrected")).text(), /Revised after claim/);
  await action("cto", { action: "reopenInvitation", candidateId: withdrawal.id });
  await action(winner, { action: "claim", taskId: editableId }, 409);
  await action("otherlead", { action: "restoreTask", taskId: editableId }, 404);
  assert.match(await (await request(`/assessments?section=tasks&task=${editableId}`, "lead")).text(), /Restore task/);
  await action("lead", { action: "restoreTask", taskId: editableId });
  await action(winner, { action: "claim", taskId: editableId }, 409);
  const [restoredTask] = await sql`select archived_at from assessment_task where id = ${editableId}`;
  assert.equal(restoredTask.archived_at, null);
  const [restoredClaim] = await sql`select id from assessment_attempt where task_id = ${editableId} and state = 'claimed'`;
  await action("otherlead", { action: "release", attemptId: restoredClaim.id });
  assert.match(await (await request("/assessment", winner)).text(), /Revised after claim/);
  assert.equal((await request("/api/assessment/attachments/" + originalBrief.file_id, winner)).status, 404);
  await action("lead", { action: "deleteDraft", taskId: taskIds[5] });
  await action("lead", { action: "deleteDraft", taskId: taskIds[2] });
  const removedDrafts = await sql`select count(*)::int as n from assessment_task where id in (${taskIds[5]}, ${taskIds[2]})`;
  assert.equal(removedDrafts[0].n, 0);
  ok("revision, archive and restore respect authorization, preserve exclusive claims, and keep files");
  ok("unused assessment drafts can be deleted");

  const partialDraft = await action("lead", {
    action: "prepareTask", taskId: taskIds[7], title: "Resume uploads", instructions: "Two briefings",
    files: ["first.pdf", "second.pdf"].map((name) => ({ name, size: fixture.length })),
  });
  const firstUpload = partialDraft.uploads[0];
  assert.equal((await fetch(firstUpload.url, { method: "PUT", body: fixture,
    headers: { "content-type": firstUpload.contentType } })).status, 200);
  const inspectDraft = { action: "draftFiles", taskId: taskIds[7] };
  await action("otherlead", inspectDraft, 404);
  assert.deepEqual((await action("lead", inspectDraft)).files.map((file) => [file.filename, file.uploaded]),
    [["first.pdf", true], ["second.pdf", false]]);
  const resumed = await action("lead", { action: "prepareTask", taskId: taskIds[7], resume: true });
  assert.deepEqual(resumed.uploads.map((file) => file.filename), ["second.pdf"]);
  const pending = resumed.uploads[0];
  assert.equal((await fetch(pending.url, { method: "PUT", body: fixture,
    headers: { "content-type": pending.contentType } })).status, 200);
  await action("lead", { action: "publishTask", taskId: taskIds[7] });
  ok("reopened drafts identify saved files and upload only missing files");

  const [chat] = await sql`
    insert into chat_thread (user_id, repo, issue_number, agent)
    select id, 'assessment-fixture/board', 1, 'scribe' from app_user where email = ${email("member")} returning id, user_id`;
  await sql`insert into chat_message (thread_id, role, content)
    select ${chat.id}, 'user', 'Message ' || n from generate_series(1, 60) n`;
  const threadUrl = "/api/chat/history?repo=assessment-fixture%2Fboard&issue=1&agent=scribe";
  const latest = await (await request(threadUrl, "member")).json();
  assert.equal(latest.messages.length, 50);
  assert.equal(latest.messages[0].content, "Message 11");
  const older = await (await request(`${threadUrl}&before=${latest.before}`, "member")).json();
  assert.equal(older.messages.length, 10);
  assert.equal(older.messages[0].content, "Message 1");
  const setArchived = (user, archived) => request(threadUrl, user, { archived }, {}, "PATCH");
  assert.equal((await setArchived("cto", true)).status, 404);
  assert.deepEqual(await (await request(threadUrl, "cto")).json(), { agent: "scribe", messages: [] });
  await assert.rejects(sql.begin(async (tx) => {
    await tx`select set_config('app.user_id', ${chat.user_id}, true), set_config('app.user_role', 'member', true)`;
    await tx`set local role authenticated`;
    await tx`update chat_thread set repo = 'different/repo' where id = ${chat.id}`;
  }), { code: "42501" });
  assert.deepEqual(await (await setArchived("member", true)).json(), { archived: true });
  assert.match(await (await request("/agents", "member")).text(), /Archived conversations.*\(.*1.*\)/s);
  const archivedTaskPage = await (await request("/task/assessment-fixture/board/1?agent=scribe", "member")).text();
  assert.match(archivedTaskPage, /Restore conversation/);
  assert.match(archivedTaskPage, /https:\/\/github\.com\/assessment-fixture\/board\/actions\/runs\/42[^"]*">Unit tests<\/a>/);
  const archivedPage = await (await request(threadUrl, "member")).json();
  assert.equal(archivedPage.archived, true);
  assert.deepEqual(archivedPage.messages, latest.messages);
  assert.equal((await request("/api/chat", "member", {
    owner: "assessment-fixture", name: "board", issue: 1, agent: "scribe", message: "Keep this out of the transcript",
  })).status, 409);
  assert.deepEqual(await (await setArchived("member", false)).json(), { archived: false });
  const restoredChat = await (await request(threadUrl, "member")).json();
  assert.equal(restoredChat.archived, false);
  assert.deepEqual(restoredChat.messages, latest.messages);
  ok("conversations preserve private history and pagination across archive and restore");

  const adminSetup = { email: email("staff-added"), githubLogin: login("new-staff"), role: "lead" };
  assert.equal((await request("/api/admin/people", "lead", adminSetup)).status, 403);
  assert.equal((await request("/api/admin/people", "cto", adminSetup)).status, 201);
  assert.equal((await request("/api/admin/people", "cto", { ...adminSetup, email: email("duplicate-staff") })).status, 409);
  assert.match(await (await request("/admin?q=staff-added", "cto")).text(), /staff-added/);
  ok("dashboard onboarding assigns access only for admins and detects GitHub username conflicts");

  const staffMenu = (await (await request("/assessments", "cto")).text())
    .match(/<details class="account-menu">([\s\S]*?)<\/details>/)?.[1];
  assert.match(staffMenu ?? "", /Sign out/);
  const signOutAction = staffMenu?.match(/name="(\$ACTION_ID_[^"]+)"/)?.[1];
  assert.ok(signOutAction, "Sign out has a form action");
  const signOutForm = new FormData();
  signOutForm.set(signOutAction, "");
  const signedOut = await fetch(base + "/assessments", {
    method: "POST", redirect: "manual", body: signOutForm,
    headers: { cookie: await cookie("cto"), origin: base },
  });
  assert.equal(signedOut.status, 303);
  assert.equal(new URL(signedOut.headers.get("location"), base).pathname, "/login");
  assert.ok(signedOut.headers.getSetCookie().some((value) => value.includes("Max-Age=0")));
  ok("staff sign-out clears the local app session and returns to login");

  const [member] = await sql`select id from app_user where email = ${email("member")}`;
  const [leave] = await sql`insert into leave_request (user_id, kind, starts_on, ends_on, status)
    values (${member.id}, 'planned', '2027-05-03', '2027-05-05', 'approved') returning id`;
  assert.equal((await request("/api/leave/change", "member",
    { action: "request", id: leave.id, starts: "2027-05-07", ends: "2027-05-09" })).status, 200);
  const [change] = await sql`select id from leave_change_request where leave_id = ${leave.id}`;
  assert.equal((await request("/api/leave/change", "member", { action: "approved", id: change.id })).status, 403);
  assert.equal((await request("/api/leave/change", "cto", { action: "approved", id: change.id })).status, 200);
  assert.equal((await request("/api/leave/change", "cto", { action: "approved", id: change.id })).status, 409);
  const [changedLeave] = await sql`select starts_on::text from leave_request where id = ${leave.id}`;
  assert.equal(changedLeave.starts_on, "2027-05-07");
  ok("leave date changes require a second person and stale decisions are refused");

  const proposal = { repo: "assessment-fixture/board", prompt: "", tasks: [
    { id: randomUUID(), title: "Response lost fixture", body: "One issue only." },
    { id: randomUUID(), title: "Retry fixture", body: "Keep this editable." },
  ] };
  const firstPlan = await (await request("/api/plan/open", "cto", proposal)).json();
  assert.equal(firstPlan.failed, 2);
  const retry = { ...proposal, tasks: [proposal.tasks[0], { ...proposal.tasks[1], title: "Corrected fixture" }] };
  const recovered = await (await request("/api/plan/open", "cto", retry)).json();
  assert.equal(recovered.opened, 2);
  const repeated = await (await request("/api/plan/open", "cto", retry)).json();
  assert.deepEqual(repeated.results, recovered.results);
  const [ledger] = await sql`select count(*)::int as n from plan_issue_publication where state = 'created'`;
  assert.equal(ledger.n, 2);
  ok("plan publishing recovers a lost response and retries rejected issues without opening duplicates");

  const dispatch = (n) => request("/api/agents/run", "cto", { repo: "assessment-fixture/board", issue: n, agent: "scribe" });
  const runs = await Promise.all([dispatch(1), dispatch(1), dispatch(2), dispatch(3)]);
  assert.deepEqual(runs.map((result) => result.status).sort(), [200, 200, 429, 429]);
  const [stale] = await sql`update agent_run set status = 'queued', started_at = now() - interval '2 hours'
    where id = (select id from agent_run where requester_id =
      (select id from app_user where email = ${email("cto")}) order by started_at limit 1)
    returning id, issue_number`;
  assert.ok(stale);
  assert.equal((await dispatch(stale.issue_number)).status, 200);
  const callback = async (status) => request("/api/webhooks/agent", undefined,
    { run_id: stale.id, status }, { "x-ops-secret": testKey });
  assert.equal((await callback("failure")).status, 200);
  assert.equal((await (await callback("success")).json()).status, "failure");
  ok("agent runs enforce the limit, recover expired dispatches, and keep the first terminal result");

  const attentionResponse = await request("/api/attention", "cto");
  assert.match(attentionResponse.headers.get("server-timing"), /db;dur=.*github;dur=/);
  const attention = await attentionResponse.json();
  assert.deepEqual(attention.reviews.map((review) => review.label), ["assessment-fixture/board#42", "assessment-fixture/board#43"]);
  assert.deepEqual((await (await request("/api/attention", "member")).json()).reviews, []);
  ok("personal GitHub review requests page through results and stay within configured repositories");

  {
    for (const [project, title] of [["mitra", "MITRA app build board"], ["sentinel", "SENTINEL elderly-care build board"], ["spatialcast", "SpatialCast Pro build board"]]) {
      const signedOut = await request(`/${project}`);
      assert.equal(new URL(signedOut.headers.get("location"), base).pathname, "/login");
      const page = await request(`/${project}`, "member");
      assert.equal(page.status, 200);
      assert.match(page.headers.get("cache-control"), /no-store/);
      assert.ok((await page.text()).includes(title));
    }
    const projectStore = "/api/boards/mitra/board";
    assert.equal((await request(projectStore)).status, 401);
    assert.equal((await request(projectStore, "member", { seed: true })).status, 403);
    assert.equal((await request(projectStore, "cto", { seed: { tasks: [{ id: "fake" }] } })).status, 200);
    const initialPlan = await (await request(projectStore, "cto")).json();
    assert.equal(initialPlan.tasks.length, 162, "The canonical MITRA plan should be seeded, never a client-supplied replacement");
    const make = (id, title, status = "To do") => ({ op: "patch", kind: "t", id, create: true, createToken: randomUUID(), fields: { title, epic: "Local checks", status, assignee: "" } });
    const create = make("QA-RESTORE", "Project board fixture");
    for (let retry = 0; retry < 2; retry++) {
      const result = await (await request(projectStore, "cto", { ops: [create] })).json();
      assert.deepEqual(result.results, [{ ok: true }]);
    }
    const collision = await (await request(projectStore, "cto", { ops: [make(create.id, "Different task")] })).json();
    assert.equal(collision.results[0].error, "id_taken");
    const invalid = await (await request(projectStore, "cto", { ops: [{ ...make("QA-BAD", "Invalid"), fields: {} }] })).json();
    assert.equal(invalid.results[0].error, "bad_op");
    const invalidDecision = await (await request(projectStore, "cto", { ops: [{ op: "patch", kind: "d", id: initialPlan.decisions[0].id, fields: { status: "INVALID" } }] })).json();
    assert.equal(invalidDecision.results[0].error, "bad_op");
    const publishProject = (id) => request("/api/boards/mitra/start", "cto", { id, repo: "assessment-fixture/board" });
    const [first, second] = await Promise.all([publishProject(create.id), publishProject(create.id)]);
    assert.ok([first.status, second.status].includes(201));
    const linkedPlan = await (await request(projectStore, "cto")).json();
    const task = linkedPlan.tasks.find((item) => item.id === create.id);
    assert.match(task.issue, /^assessment-fixture\/board#\d+$/);
    assert.equal(linkedPlan.tasks.filter((item) => item.id === create.id).length, 1);
    await request(projectStore, "cto", { ops: [{ op: "patch", kind: "t", id: task.id, fields: { issue: "other/repo#1", status: "Done", assignee: "another" } }] });
    const unchanged = (await (await request(projectStore, "cto")).json()).tasks.find((item) => item.id === task.id);
    assert.equal(unchanged.issue, task.issue);
    assert.equal(unchanged.status, "To do");
    assert.equal(unchanged.assignee, "");
    assert.equal((await (await request(projectStore, "cto", { ops: [{ op: "del", kind: "t", id: task.id }] })).json()).results[0].error, "linked");
    const deferred = make("QA-DEFER", "Deferred fixture", "Deferred (v1.1)");
    const lost = make("QA-LOST", "Response lost fixture");
    await request(projectStore, "cto", { ops: [deferred, lost] });
    const bulk = await (await request("/api/boards/mitra/start-many", "cto", { ids: [deferred.id], repo: "assessment-fixture/board" })).json();
    assert.equal(bulk.started, 0);
    assert.equal((await publishProject(lost.id)).status, 502);
    assert.equal((await publishProject(lost.id)).status, 201, "Retry should link the issue created before the transport failure");
    const live = await request("/api/boards/mitra/live", "cto");
    assert.equal(live.status, 200);
    assert.equal((await live.json()).live[create.id].ref, task.issue);
    await request(projectStore, "cto", { seed: true });
    const preserved = await (await request(projectStore, "cto")).json();
    assert.equal(preserved.tasks.find((item) => item.id === create.id).issue, task.issue, "Seeding an existing board must preserve its links");
    const work = (await (await request("/api/tasks", "cto")).json()).tasks;
    assert.equal(work.filter((item) => item.title === "QA-RESTORE: Project board fixture").length, 1);
    assert.equal(work.filter((item) => item.title === "QA-LOST: Response lost fixture").length, 1);
    ok("project plans preserve existing data, restrict candidate access, prevent duplicate creation and derive linked task state from GitHub");
  }
} catch (error) {
  console.error(error);
  if (appOutput) console.error(appOutput);
  process.exitCode = 1;
} finally {
  if (app && app.exitCode === null) {
    const exited = once(app, "exit").catch(() => {});
    app.kill();
    await Promise.race([exited, delay(5000, undefined, { ref: false })]);
  }
  storage.closeAllConnections();
  await new Promise((resolve) => storage.close(resolve));
  try {
    await sql.begin(async (tx) => {
      await tx`delete from leave_change_request where leave_id in (select id from leave_request where user_id in (select id from app_user where email like ${prefix}))`;
      await tx`delete from leave_request where user_id in (select id from app_user where email like ${prefix})`;
      await tx`delete from plan_issue_publication where requester_id in (select id from app_user where email like ${prefix})`;
      await tx`delete from agent_run where requester_id in (select id from app_user where email like ${prefix})`;
      await tx`delete from assessment_registration_change where candidate_id in (select id from assessment_candidate where email like ${prefix})`;
      await tx`delete from assessment_event where attempt_id in (select id from assessment_attempt where task_id in ${tx(taskIds)})`;
      await tx`delete from assessment_attempt where task_id in ${tx(taskIds)}`;
      await tx`delete from assessment_attachment where task_id in (
        select id from assessment_task where id in ${tx(taskIds)} or replaces_task_id in ${tx(taskIds)})`;
      await tx`delete from assessment_task where id in ${tx(taskIds)} or replaces_task_id in ${tx(taskIds)}`;
      await tx`delete from role_change where subject_id in (select id from app_user where email like ${prefix})`;
      await tx`delete from assessment_candidate where email like ${prefix}`;
      await tx`delete from app_user where email like ${prefix}`;
    });
  } finally {
    await sql.end();
  }
}
if (!process.exitCode) console.log(`Passed ${checkCount} assessment workflow scenarios.`);
