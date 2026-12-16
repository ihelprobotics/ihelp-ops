import { NextResponse } from "next/server";
import { contentSecurityPolicy, storageUploadOrigin } from "@/lib/content-security-policy.mjs";

export function middleware() {
  // The staff page checks current access. Its document also needs to allow
  // signed uploads to this deployment's configured Storage origin.
  const response = NextResponse.next();
  response.headers.set("Content-Security-Policy", contentSecurityPolicy(storageUploadOrigin(process.env.SUPABASE_URL)));
  return response;
}

export const config = {
  matcher: ["/assessments"],
};
