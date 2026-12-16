import type { TransactionSql } from "postgres";

export async function githubLoginInUse(tx: TransactionSql, login: string, accountId?: string) {
  const [conflict] = await tx`
    select id from app_user
      where lower(gh_login) = lower(${login}) and id is distinct from ${accountId ?? null}::uuid
    union all
    select id from assessment_candidate
      where lower(github_login) = lower(${login}) and state = 'invited'
    limit 1`;
  return !!conflict;
}
