import { AsyncLocalStorage } from "node:async_hooks";
import { NextResponse, type NextRequest } from "next/server";
import { InvalidCheck } from "@auth/core/errors";

const googleCallback = new AsyncLocalStorage<{ invalidCheck: boolean }>();

export function logPortalAuthError(error: Error) {
  const callback = googleCallback.getStore();
  if (callback && error instanceof InvalidCheck) {
    callback.invalidCheck = true;
    const cause = error.cause?.err;
    const reason = cause instanceof InvalidCheck ? "missing check cookie" : cause?.name ?? "invalid check cookie";
    console.warn("Google sign-in challenge rejected", { reason });
    return;
  }
  console.error("Portal authentication failed", { type: (error as { type?: string }).type ?? error.name });
}

export function recoverGoogleCallback(request: NextRequest, handler: (request: NextRequest) => Promise<Response>) {
  return googleCallback.run({ invalidCheck: false }, async () => {
    const result = await handler(request);
    const location = result.headers.get("Location");
    if (!location || !googleCallback.getStore()?.invalidCheck) return result;

    const destination = new URL("/login?error=SignInRestart", location);
    const response = NextResponse.redirect(destination, 303);
    response.headers.set("Cache-Control", "no-store");
    // A newer sign-in in the same browser may have set its own challenge.
    // Auth.js replaces the failed challenge when the user starts again.
    return response;
  });
}
