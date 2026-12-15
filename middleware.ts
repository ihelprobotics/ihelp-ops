import { NextResponse, type NextMiddleware } from "next/server";
import { auth } from "@/auth";
import { contentSecurityPolicy } from "@/lib/content-security-policy.mjs";

// Auth.js supports a direct middleware export, but omits that overload in its types.
const protect = auth as unknown as NextMiddleware;

export const middleware: NextMiddleware = (request, event) => {
  const path = request.nextUrl.pathname;
  if (request.method === "GET" && request.headers.get("rsc") === "1" &&
      (path === "/assessments" || path === "/assessments/")) {
    // The page checks live access before reading or rendering assessment data.
    // Document requests still use the role-specific policy for direct uploads.
    const response = NextResponse.next();
    response.headers.set("Content-Security-Policy", contentSecurityPolicy());
    return response;
  }
  return protect(request, event);
};

export const config = {
  runtime: "nodejs",
  matcher: [
    "/((?!api/(?:webhooks|agents/local|cron|auth|health)(?:/|$)|_next/(?:static|image)(?:/|$)|favicon\\.ico$|login(?:/|$)).*)",
  ],
};
