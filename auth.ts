import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { loadAccessIdentity, recordGoogleSignIn } from "@/app/lib/access-identity";
import { assessmentOnlyPath } from "@/app/lib/access-policy";
import { SignInUnavailable } from "@/app/lib/signin-error";
import { logPortalAuthError } from "@/app/lib/google-signin-recovery";

// Auth.js passes the same provider account object to signIn and the initial
// jwt callback. Its weak key keeps the verified identity scoped to that sign-in.
const verifiedSignIns = new WeakMap<object, NonNullable<Awaited<ReturnType<typeof recordGoogleSignIn>>>>();

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  logger: { error: logPortalAuthError },
  session: { strategy: "jwt" },
  callbacks: {
    authorized({ auth, request }) {
      const access = auth?.user?.access;
      const path = request.nextUrl.pathname;
      const api = path.startsWith("/api/");
      if (auth?.user?.accessUnavailable) {
        return api
          ? NextResponse.json({ error: "Account access could not be checked. Check the database and try again." }, { status: 503 })
          : NextResponse.redirect(new URL("/login?error=AccountCheck", request.url), 303);
      }
      if (!access) {
        return api ? NextResponse.json({ error: "Sign in with an approved Google account." }, { status: 401 }) : false;
      }
      if (access === "assessment" && !assessmentOnlyPath(path)) {
        return api
          ? NextResponse.json({ error: "Your account can only access the assessment workspace." }, { status: 403 })
          : NextResponse.redirect(new URL("/assessment", request.url), 303);
      }
      return true;
    },

    async signIn({ user, profile, account }) {
      const subject = account?.provider === "google" ? account.providerAccountId : undefined;
      if (!user.email || !account || profile?.email_verified !== true || !subject || profile.sub !== subject) return false;
      try {
        const identity = await recordGoogleSignIn(user.email, subject, user.name ?? null);
        if (!identity) return false;
        verifiedSignIns.set(account, identity);
        return true;
      } catch (cause) {
        console.error("Google sign-in account check failed", { code: (cause as { code?: string })?.code ?? "unknown" });
        throw new SignInUnavailable("Could not check the approved sign-in record.", { cause });
      }
    },

    async jwt({ token, account }) {
      if (!token.email) return null;
      if (account?.provider === "google") token.googleSubject = account.providerAccountId;
      let identity;
      try {
        identity = account ? verifiedSignIns.get(account) : undefined;
        if (identity && account) verifiedSignIns.delete(account);
        if (!identity) identity = await loadAccessIdentity(token.email);
      } catch (cause) {
        console.error("Account access lookup failed:", (cause as { code?: string })?.code ?? "unknown");
        return { email: token.email, name: token.name, picture: token.picture, sub: token.sub,
          googleSubject: token.googleSubject, accessUnavailable: true };
      }
      if (!identity) return null;
      // Members with a pre-existing session can keep it until the first verified
      // Google sign-in binds their account. Candidate sessions start bound.
      if (identity.google_subject !== (token.googleSubject ?? null) ||
          (identity.access === "assessment" && !token.googleSubject)) return null;
      delete token.accessUnavailable;
      token.email = identity.email;
      token.access = identity.access;
      token.assessmentId = identity.access === "assessment" ? identity.id : undefined;
      token.uid = identity.access === "dashboard" ? identity.id : undefined;
      token.login = identity.login;
      token.role = identity.role ?? undefined;
      token.tier = identity.tier ?? undefined;
      token.pod = identity.pod;
      return token;
    },

    async session({ session, token }) {
      Object.assign(session.user, {
        id: token.uid, access: token.access, assessmentId: token.assessmentId, accessUnavailable: token.accessUnavailable,
        login: token.login, role: token.role, tier: token.tier, pod: token.pod,
      });
      return session;
    },
  },
});
