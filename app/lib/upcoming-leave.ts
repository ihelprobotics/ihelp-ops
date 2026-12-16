import { sql } from "@/lib/db";

export async function upcomingLeave(teamDb = sql): Promise<{
  id: string; name: string | null; pod: string | null; starts_on: string; ends_on: string; half_day: boolean;
}[]> {
  return teamDb<{ id: string; name: string | null; pod: string | null; starts_on: string; ends_on: string; half_day: boolean }[]>`
    select id, name, pod, starts_on::text, ends_on::text, half_day
    from team_upcoming_leave order by starts_on, name`;
}
