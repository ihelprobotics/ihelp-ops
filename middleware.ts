// Use Node middleware so every protected request can read live account access.
export { auth as middleware } from "@/auth";

export const config = {
  runtime: "nodejs",
  matcher: [
    "/((?!api/(?:webhooks|agents/local|cron|auth|health)(?:/|$)|_next/(?:static|image)(?:/|$)|favicon\\.ico$|login(?:/|$)).*)",
  ],
};
