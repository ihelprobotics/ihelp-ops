// The build boards' shared store: Upstash Redis, over its REST API. One
// database, one key prefix per board (app/lib/plan-boards.ts).
//
// A board is a plan, not work. Its tasks are a breakdown somebody wrote
// before any of it was started — what to do, what it depends on, which
// decision gates it — and a plan is edited by hand, by several people at once.
// That is a different thing from a task on the Ops board, which is a GitHub
// issue whose status nobody types. So it lives in its own store, and the line
// between the two is one field: `issue`.
//
//   No `issue`   A planning row. Status is typed, because nothing has
//                happened that could prove it.
//   `issue` set  Started in Ops. The row points at owner/name#n, and its status
//                and assignee are derived from GitHub like every other task
//                here. The store refuses a typed status or assignee for it, and
//                nobody can type the link — only app/lib/plan-start.ts writes
//                it, after the issue exists.
//
// Why Redis and not the Postgres behind lib/db.ts: the MITRA board was already
// live on this store, with the team's edits in it, before it moved into Ops.
// Moving it would have meant a migration of data people are actively changing,
// for no gain in what the board can do; later boards share it so there is one
// store, not two. No npm dependency — this is fetch.
//
// Layout, for <b> the board's key (mitra, sentinel, spatialcast):
//   <b>:rev            integer, bumped on every write (clients poll it)
//   <b>:seeded         set once when the board is first loaded from the page
//   <b>:tids           sorted set: task id -> display order
//   <b>:t:<id>         hash: task fields
//   <b>:dids           sorted set: decision id -> display order
//   <b>:d:<id>         hash: decision fields
//
// The standalone copies of the boards (mitra-build-board.vercel.app,
// sentinel-build-board.vercel.app) read and write the same keys.
//
// Each edit writes only the fields that changed, so two people editing
// different fields of one task never overwrite each other.

type Kind = "t" | "d";

// The board key is checked against PLAN_BOARDS by every route before it gets
// here, so it is never caller-chosen text in a Redis key.
function keys(board: string) {
  const P = board + ":";
  return { P, REV: P + "rev", KINDS: { t: P + "tids", d: P + "dids" } as Record<Kind, string> };
}

export const ID_RE = /^[A-Za-z0-9_$-]{1,24}$/;
const FIELD_RE = /^[a-z]{1,16}$/;
const MAX_VAL = 8000;

/** owner/name#number — the only shape `issue` holds once a task is started. */
export const ISSUE_RE = /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)#(\d+)$/;

// Returns 0 when patching an item that no longer exists, -1 when creating an id
// that is already taken, otherwise the new revision. Drops `issue` always, and
// `status` and `assignee` once the task is linked: both come from GitHub now.
const PATCH_LUA = `
local exists = redis.call('ZSCORE', KEYS[1], ARGV[1])
if ARGV[2] == '1' then
  if exists then
    if redis.call('HGET', KEYS[2], 'createtoken') == ARGV[4] then return tonumber(redis.call('GET', KEYS[3])) or 1 end
    return -1
  end
  redis.call('ZADD', KEYS[1], ARGV[3], ARGV[1])
  redis.call('HSET', KEYS[2], 'createtoken', ARGV[4])
elseif not exists then
  return 0
end
local linked = redis.call('HGET', KEYS[2], 'issue')
linked = linked and linked ~= ''
local out = {}
for i = 5, #ARGV, 2 do
  local k = ARGV[i]
  if k ~= 'issue' and k ~= 'startrepo' and k ~= 'createtoken' and not ((k == 'status' or k == 'assignee') and linked) then
    out[#out + 1] = k
    out[#out + 1] = ARGV[i + 1]
  end
end
if #out > 0 then redis.call('HSET', KEYS[2], unpack(out)) end
return redis.call('INCR', KEYS[3])`;

// -2 when the task is linked to an issue: deleting the row would leave a live
// issue that nothing on the board points at.
const DEL_LUA = `
local linked = redis.call('HGET', KEYS[2], 'issue')
if linked and linked ~= '' then return -2 end
local n = redis.call('ZREM', KEYS[1], ARGV[1])
redis.call('DEL', KEYS[2])
if n == 0 then return 0 end
return redis.call('INCR', KEYS[3])`;

// 'ok' when this caller now holds the claim; 'gone' when the task does not
// exist; otherwise the value already there (a link, or somebody else's claim).
const CLAIM_LUA = `
if not redis.call('ZSCORE', KEYS[2], ARGV[1]) then return 'gone' end
local cur = redis.call('HGET', KEYS[1], 'issue')
if cur and cur ~= '' then return cur end
redis.call('HSET', KEYS[1], 'issue', 'pending:' .. ARGV[2], 'startrepo', ARGV[3])
redis.call('INCR', KEYS[3])
return 'ok'`;

// Keep an uncertain claim until the GitHub issue can be reconciled.
const SETTLE_LUA = `
if redis.call('HGET', KEYS[1], 'issue') ~= ARGV[1] then return 0 end
if ARGV[2] == '' then redis.call('HDEL', KEYS[1], 'issue')
else redis.call('HSET', KEYS[1], 'issue', ARGV[2]) end
redis.call('HDEL', KEYS[1], 'startrepo')
return redis.call('INCR', KEYS[2])`;

const SEED_LUA = `
if redis.call('GET', KEYS[1]) then return 0 end
for i = 2, #KEYS do if redis.call('EXISTS', KEYS[i]) > 0 then return -1 end end
local items = cjson.decode(ARGV[1])
for index, item in ipairs(items) do
  local set = item[1] == 't' and KEYS[3] or KEYS[4]
  redis.call('ZADD', set, item[3], item[2])
  if #item[4] > 0 then redis.call('HSET', KEYS[index + 4], unpack(item[4])) end
end
redis.call('SET', KEYS[1], '1')
redis.call('INCR', KEYS[2])
return 1`;

function config() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)?.trim().replace(/\/+$/, "");
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  if (!url || !token) {
    throw new Error(
      "KV_REST_API_URL and KV_REST_API_TOKEN are not set, so the build boards' store cannot be reached. Connect the mitra-board-kv Upstash database to this Vercel project (Storage tab), or copy both values from the mitra-build-board project."
    );
  }
  return { url, token };
}

async function pipeline(cmds: (string | number)[][]): Promise<any[]> {
  const { url, token } = config();
  let r: Response;
  try {
    r = await fetch(url + "/pipeline", {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify(cmds),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e: any) {
    throw new Error(`The build boards' store (Upstash) did not answer: ${e?.message ?? e}. Check the database in the Vercel Storage tab.`);
  }
  if (!r.ok) {
    throw new Error(
      `The build boards' store answered ${r.status}.` +
        (r.status === 401 ? " KV_REST_API_TOKEN is wrong or was rotated." : " Check the Upstash database in the Vercel Storage tab.")
    );
  }
  const out = await r.json();
  if (!Array.isArray(out) || out.length !== cmds.length) throw new Error("Upstash returned an incomplete response. Check the project board store.");
  return out.map((x: any) => {
    if (x.error) throw new Error(`The build boards' store refused a command: ${x.error}`);
    return x.result;
  });
}

const toObj = (flat: string[]) => {
  const o: Record<string, string> = {};
  for (let i = 0; i < flat.length; i += 2) if (flat[i] !== "createtoken") o[flat[i]] = flat[i + 1];
  return o;
};

async function readKind(board: string, kind: Kind) {
  const { P, KINDS } = keys(board);
  const [ids] = await pipeline([["ZRANGE", KINDS[kind], 0, -1]]);
  if (!ids.length) return [];
  const rows = await pipeline(ids.map((id: string) => ["HGETALL", P + kind + ":" + id]));
  return ids.map((id: string, i: number) => Object.assign(toObj(rows[i] || []), { id }));
}

function cleanFields(fields: unknown): string[] {
  const flat: string[] = [];
  for (const [k, v] of Object.entries((fields as Record<string, unknown>) || {})) {
    if (k === "id" || k === "issue" || k === "startrepo" || k === "createtoken" || !FIELD_RE.test(k)) continue;
    flat.push(k, String(v == null ? "" : v).slice(0, MAX_VAL));
  }
  return flat;
}

function validPatch(board: string, kind: Kind, op: any) {
  const fields = op.fields;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) return false;
  if (op.create && (typeof op.createToken !== "string" || !/^[a-zA-Z0-9-]{8,64}$/.test(op.createToken) ||
      typeof fields.title !== "string" || !fields.title.trim() || typeof fields.status !== "string")) return false;
  if (kind === "t") {
    if ((op.create || Object.hasOwn(fields, "epic")) && (typeof fields.epic !== "string" || !fields.epic.trim())) return false;
    const allowed = board === "mitra" ? ["To do", "In progress", "In review", "Blocked", "Done", "Deferred (v1.1)"]
      : ["To do", "In progress", "Needs verification", "Blocked", "Done", "Existing"];
    if (Object.hasOwn(fields, "status") && !allowed.includes(fields.status)) return false;
  }
  if (kind === "d" && Object.hasOwn(fields, "status") && !["OPEN", "ACTION", "DECIDED"].includes(fields.status)) return false;
  return true;
}

export async function revision(board: string): Promise<{ rev: number; seeded: boolean }> {
  const { P, REV } = keys(board);
  const [rev, seeded] = await pipeline([["GET", REV], ["GET", P + "seeded"]]);
  return { rev: Number(rev || 0), seeded: !!seeded };
}

export async function readBoard(board: string) {
  const { rev, seeded } = await revision(board);
  const [tasks, decisions] = await Promise.all([readKind(board, "t"), readKind(board, "d")]);
  return { rev, seeded, tasks, decisions };
}

export async function readTask(board: string, id: string): Promise<Record<string, string> | null> {
  const { P, KINDS } = keys(board);
  const [inSet, flat] = await pipeline([["ZSCORE", KINDS.t, id], ["HGETALL", P + "t:" + id]]);
  return inSet == null ? null : Object.assign(toObj(flat || []), { id });
}

/** Runs once, ever: the first page load fills an empty store from its own data. */
export async function seed(board: string, body: { tasks: Record<string, string>[]; decisions: Record<string, string>[] }) {
  const { P, REV, KINDS } = keys(board);
  const items: [Kind, string, number, string[]][] = [];
  for (const kind of ["t", "d"] as Kind[]) {
    const list = kind === "t" ? body.tasks : body.decisions;
    list.forEach((item, order) => {
      if (!item || !ID_RE.test(item.id)) throw new Error(`The archived ${board} plan contains an invalid ${kind} id.`);
      const attributes = cleanFields(item);
      if (kind === "t" && ISSUE_RE.test(item.issue || "")) attributes.push("issue", item.issue);
      items.push([kind, item.id, order, attributes]);
    });
  }
  const seedKeys = [P + "seeded", REV, KINDS.t, KINDS.d, ...items.map(([kind, id]) => P + kind + ":" + id)];
  const [result] = await pipeline([["EVAL", SEED_LUA, seedKeys.length, ...seedKeys, JSON.stringify(items)]]);
  if (result === -1) throw new Error(`The ${board} store already contains plan data without its seed marker. Check the existing Upstash data before initializing it.`);
}

export type OpResult = { ok: true } | { ok: false; error: "bad_op" | "id_taken" | "gone" | "linked" };

export async function applyOps(board: string, ops: any[]): Promise<OpResult[]> {
  const { P, REV, KINDS } = keys(board);
  const results: OpResult[] = ops.map(() => ({ ok: false, error: "bad_op" }));
  const commands: (string | number)[][] = [];
  const indexes: number[] = [];
  for (const [index, op] of ops.entries()) {
    const kind = op?.kind as Kind;
    const zkey = Object.hasOwn(KINDS, kind) ? KINDS[kind] : undefined;
    if (!zkey || typeof op.id !== "string" || !ID_RE.test(op.id)) continue;
    const hkey = P + kind + ":" + op.id;
    if (op.op === "del") {
      commands.push(["EVAL", DEL_LUA, 3, zkey, hkey, REV, op.id]);
    } else if (op.op === "patch") {
      if (!validPatch(board, kind, op)) continue;
      const create = op.create ? "1" : "0";
      const order = Number.isFinite(op.order) ? op.order : Date.now();
      commands.push(["EVAL", PATCH_LUA, 3, zkey, hkey, REV, op.id, create, order, op.create ? op.createToken : "", ...cleanFields(op.fields)]);
    } else continue;
    indexes.push(index);
  }
  if (commands.length) (await pipeline(commands)).forEach((r, i) => {
    const index = indexes[i];
    results[index] = r === -2 ? { ok: false, error: "linked" }
      : r === -1 ? { ok: false, error: "id_taken" }
      : r === 0 && ops[index].op === "patch" ? { ok: false, error: "gone" } : { ok: true };
  });
  return results;
}

/**
 * Reserve a task for starting, so two people pressing Start at once open one
 * issue rather than two. Returns the claim token, or why there is none.
 */
export async function claimTask(board: string, id: string, repo: string): Promise<{ token: string } | { gone: true } | { existing: string }> {
  const { P, REV, KINDS } = keys(board);
  const now = String(Date.now());
  const [r] = await pipeline([["EVAL", CLAIM_LUA, 3, P + "t:" + id, KINDS.t, REV, id, now, repo]]);
  if (r === "ok") return { token: "pending:" + now };
  if (r === "gone") return { gone: true };
  return { existing: String(r) };
}

/** Swap the claim for the issue it produced, or release it with `ref` empty. */
export async function settleClaim(board: string, id: string, token: string, ref: string): Promise<boolean> {
  const { P, REV } = keys(board);
  const [r] = await pipeline([["EVAL", SETTLE_LUA, 2, P + "t:" + id, REV, token, ref]]);
  return r !== 0;
}
