import { NextResponse, type NextMiddleware } from "next/server";
import { auth } from "@/auth";
import { contentSecurityPolicy, storageUploadOrigin } from "@/lib/content-security-policy.mjs";

// Auth.js supports a direct middleware export, but omits that overload in its types.
const protect = auth as unknown as NextMiddleware;

export const middleware: NextMiddleware = (request, event) => {
  const path = request.nextUrl.pathname;
  if (request.method === "GET" && (path === "/assessments" || path === "/assessments/")) {
    // The page checks live access before reading or rendering assessment data.
    const response = NextResponse.next();
    response.headers.set("Content-Security-Policy", contentSecurityPolicy(storageUploadOrigin(process.env.SUPABASE_URL)));
    return response;
  }
  // Signed-in pages check live access before reading data. Doing these page
  // lookups in middleware as well would check the same account twice.
  if (!path.startsWith("/api/") || path === "/api/tasks" || path === "/api/attention") return NextResponse.next();
  return protect(request, event);
};

export const config = {
  runtime: "nodejs",
  matcher: [
    "/((?!api/(?:webhooks|agents/local|cron|auth|health)(?:/|$)|_next/(?:static|image)(?:/|$)|favicon\\.ico$|login(?:/|$)).*)",
  ],
};
