import { handlers } from "@/auth";
import type { NextRequest } from "next/server";
import { recoverGoogleCallback } from "@/app/lib/google-signin-recovery";

export function GET(request: NextRequest) {
  if (request.nextUrl.pathname === "/api/auth/callback/google") {
    return recoverGoogleCallback(request, handlers.GET);
  }
  return handlers.GET(request);
}

export const POST = handlers.POST;
