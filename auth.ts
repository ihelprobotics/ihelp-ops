import NextAuth from "next-auth";
import { NextResponse } from "next/server";
import { authConfig } from "@/auth.config";
import { loadAccessIdentity, recordGoogleSignIn } from "@/app/lib/access-identity";
import { assessmentOnlyPath } from "@/app/lib/access-policy";
import { SignInUnavailable } from "@/app/lib/signin-error";
import { canManageAssessments } from "@/app/lib/roles";
import { contentSecurityPolicy, storageUploadOrigin } from "@/lib/content-security-policy.mjs";

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  session: { strategy: "jwt" },
  callbacks: {
    authorized({ auth, request }) {
      const access = auth?.user?.access;
      const path = request.nextUrl.pathname;
      const api = path.startsWith("/api/");
      if (auth?.user?.accessUnavailable) {
        return api
          ? NextResponse.json({ error: "Account access could not be checked. Check the database and try again." }, { status: 503 })
          : NextResponse.redirect(new URL("/login?error=Configuration", request.url), 303);
      }
      if (!access) {
        return api ? NextResponse.json({ error: "Sign in with an approved Google account." }, { status: 401 }) : false;
      }
      if (access === "assessment" && !assessmentOnlyPath(path)) {
        return api
          ? NextResponse.json({ error: "Your account can only access the assessment workspace." }, { status: 403 })
          : NextResponse.redirect(new URL("/assessment", request.url), 303);
      }
      if (path === "/assessments" || path === "/assessments/") {
        const origin = canManageAssessments(auth.user.role ?? "") ? storageUploadOrigin(process.env.SUPABASE_URL) : undefined;
        const response = NextResponse.next();
        response.headers.set("Content-Security-Policy", contentSecurityPolicy(origin));
        return response;
      }
      return true;
    },

    async signIn({ user, profile, account }) {
      const subject = account?.provider === "google" ? account.providerAccountId : undefined;
      if (!user.email || profile?.email_verified !== true || !subject || profile.sub !== subject) return false;
      try {
        return await recordGoogleSignIn(user.email, subject, user.name ?? null);
      } catch (cause) {
        throw new SignInUnavailable("Could not check the approved sign-in record.", { cause });
      }
    },

    async jwt({ token, account }) {
      if (!token.email) return null;
      if (account?.provider === "google") token.googleSubject = account.providerAccountId;
      let identity;
      try {
        identity = await loadAccessIdentity(token.email);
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
