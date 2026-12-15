// Use a disposable database. Assessment checks start a built app with
// isolated Google, GitHub and Storage fixtures.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import postgres from "postgres";

const connection = process.env.PORTAL_TEST_DATABASE_URL;
assert.ok(connection, "Set PORTAL_TEST_DATABASE_URL to a disposable local PostgreSQL database.");
const host = new URL(connection).hostname;
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(host), "Portal tests require a loopback database.");
const sql = postgres(connection, { max: 1, onnotice: () => {} });
try {
  const [existing] = await sql`select to_regclass('public.app_user') as table_name`;
  assert.equal(existing.table_name, null, "Use an empty database for the portal test suite.");
  await sql`do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$`;
  // Mirror Supabase's existing public-schema grants so tests exercise row
  // policies, including assertions about rows an authenticated role cannot delete.
  await sql`alter default privileges in schema public grant select, insert, update, delete on tables to authenticated`;
  await sql`alter default privileges in schema public grant select, usage on sequences to authenticated`;
  for (const schema of [
    "schema.sql", "schema-people.sql", "schema-people-growth.sql", "schema-note-access.sql",
    "schema-leave-rls.sql", "schema-ledger-rls.sql", "schema-role-audit.sql", "schema-chat.sql",
    "schema-constraints.sql", "schema-assessment.sql", "schema-portal-improvements.sql",
  ]) {
    await sql.unsafe(await readFile(new URL(schema, import.meta.url), "utf8"));
    console.log("Applied " + schema);
  }
  await sql`grant usage on schema public to authenticated`;
} finally {
  await sql.end();
}

for (const test of ["people-check.mjs", "rls-check.mjs", "assessment-check.mjs"]) {
  const child = spawn(process.execPath, ["--import", "./db/alias.mjs", "db/" + test], {
    stdio: "inherit",
    env: { ...process.env, DB_APP_ROLE: "authenticated", DATABASE_URL: connection, NEXT_TELEMETRY_DISABLED: "1" },
  });
  const [code] = await once(child, "exit");
  assert.equal(code, 0, test + " failed");
}
