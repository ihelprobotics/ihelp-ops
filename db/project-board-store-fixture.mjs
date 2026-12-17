// Local Upstash REST substitute for the project-board integration checks.
// Real production requests use the existing Redis database and its Lua scripts.
const values = new Map();
const hash = (key) => values.get(key) ?? new Map();
const sorted = (key) => values.get(key) ?? new Map();
const write = (key, value) => { values.set(key, value); return value; };
const bump = (key) => write(key, Number(values.get(key) ?? 0) + 1);
const fields = (flat) => new Map(Array.from({ length: flat.length / 2 }, (_, i) => [flat[i * 2], String(flat[i * 2 + 1])]));

function evaluate(script, keys, args) {
  if (script.includes("cjson.decode")) {
    if (values.has(keys[0])) return 0;
    if (keys.slice(1).some((key) => values.has(key))) return -1;
    const records = JSON.parse(args[0]);
    records.forEach(([kind, id, order, flat], index) => {
      const key = keys[kind === "t" ? 2 : 3];
      write(key, sorted(key).set(id, order));
      write(keys[index + 4], fields(flat));
    });
    write(keys[0], "1");
    bump(keys[1]);
    return 1;
  }
  if (script.includes("ARGV[2] == '1'")) {
    const [id, create, order, token, ...flat] = args;
    const set = sorted(keys[0]);
    if (create === "1" && set.has(id)) return hash(keys[1]).get("createtoken") === token ? values.get(keys[2]) ?? 1 : -1;
    if (create !== "1" && !set.has(id)) return 0;
    if (create === "1") write(keys[0], set.set(id, order));
    const item = hash(keys[1]);
    if (create === "1") item.set("createtoken", token);
    for (const [key, value] of fields(flat)) {
      if (key === "issue" || key === "startrepo" || key === "createtoken" || (item.get("issue") && ["status", "assignee"].includes(key))) continue;
      item.set(key, value);
    }
    write(keys[1], item);
    return bump(keys[2]);
  }
  if (script.includes("redis.call('ZREM'")) {
    if (hash(keys[1]).get("issue")) return -2;
    if (!sorted(keys[0]).delete(args[0])) return 0;
    values.delete(keys[1]);
    return bump(keys[2]);
  }
  if (script.includes("'pending:' .. ARGV[2]")) {
    if (!sorted(keys[1]).has(args[0])) return "gone";
    const item = hash(keys[0]);
    if (item.get("issue")) return item.get("issue");
    write(keys[0], item.set("issue", `pending:${args[1]}`).set("startrepo", args[2]));
    bump(keys[2]);
    return "ok";
  }
  if (script.includes("redis.call('HDEL', KEYS[1], 'startrepo')")) {
    const item = hash(keys[0]);
    if (item.get("issue") !== args[0]) return 0;
    if (args[1]) item.set("issue", args[1]);
    else item.delete("issue");
    item.delete("startrepo");
    return bump(keys[1]);
  }
  throw new Error("Unexpected project board script in the test store.");
}

export function projectBoardPipeline(commands) {
  return commands.map(([operation, key, ...args]) => {
    if (operation === "GET") return { result: values.get(key) ?? null };
    if (operation === "ZRANGE") return { result: [...sorted(key)].sort((a, b) => a[1] - b[1]).map(([id]) => id) };
    if (operation === "HGETALL") return { result: [...hash(key)].flat() };
    if (operation === "ZSCORE") return { result: sorted(key).get(args[0]) ?? null };
    if (operation === "EVAL") {
      const length = args[0];
      return { result: evaluate(key, args.slice(1, length + 1), args.slice(length + 1)) };
    }
    throw new Error(`Unexpected local project store command ${operation}.`);
  });
}
