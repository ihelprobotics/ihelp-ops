export type DashboardAccess = "dashboard" | "assessment";

export function normalizeEmail(email: string | null | undefined): string {
  return email?.trim().toLowerCase() ?? "";
}

export function assessmentOnlyPath(path: string): boolean {
  return path === "/assessment" || path === "/api/assessment" || path.startsWith("/api/assessment/");
}
