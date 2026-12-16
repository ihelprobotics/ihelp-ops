import type { Sql } from "postgres";
import { createDatabaseClient } from "@/lib/db";

let accountClient: Sql | undefined;
const retryable = new Set([
  "ACCESS_LOOKUP_TIMEOUT", "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_DESTROYED", "CONNECTION_ENDED",
  "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "EAI_AGAIN", "ENOTFOUND", "08001", "08003", "08006", "57P01",
]);

async function queryWithin<T>(client: Sql, run: (db: Sql) => Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error("Account access lookup timed out."), { code: "ACCESS_LOOKUP_TIMEOUT" }));
    }, timeoutMs);
  });
  try {
    return await Promise.race([run(client), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export async function queryAccountDatabase<T>(run: (db: Sql) => Promise<T>): Promise<T> {
  // Account checks can recover a stale socket without interrupting application
  // transactions. Their retry window remains bounded even if the pool stalls.
  const started = performance.now();
  for (const timeoutMs of [7_000, 3_000]) {
    const client = (accountClient ??= createDatabaseClient({ idleTimeout: 8, connectTimeout: 4 }));
    try {
      return await queryWithin(client, run, timeoutMs);
    } catch (error) {
      const code = (error as { code?: string } | null)?.code ?? "unknown";
      if (!retryable.has(code)) throw error;
      if (accountClient === client) {
        accountClient = undefined;
        // Retire the socket for new lookups while allowing an existing account
        // check on that pool to finish within its original deadline.
        void client.end({ timeout: 7 }).catch(() => {});
      }
      if (timeoutMs === 3_000) throw error;
      console.warn("Retrying account database connection", { code, elapsedMs: Math.round(performance.now() - started) });
    }
  }
  throw new Error("Account access could not be checked.");
}
