// Test-only substitutes for Google sign-in and the standard dashboard's GitHub reads.
// Auth.js still creates the login cookies and runs its callback in the app.
import { createSign, generateKeyPairSync } from "node:crypto";
import { projectBoardPipeline } from "./project-board-store-fixture.mjs";

const issuer = "https://accounts.google.com";
const keyId = "assessment-test";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const fetchLive = globalThis.fetch;
const json = (data) => Response.json(data);
const createdIssues = [];
const discovery = {
  issuer, authorization_endpoint: issuer + "/assessment-test/authorize",
  token_endpoint: issuer + "/assessment-test/token",
  jwks_uri: issuer + "/assessment-test/jwks",
  userinfo_endpoint: issuer + "/assessment-test/userinfo",
  response_types_supported: ["code"],
  id_token_signing_alg_values_supported: ["RS256"],
  subject_types_supported: ["public"],
  token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
  code_challenge_methods_supported: ["S256"],
};

function idToken(profile) {
  const now = Math.floor(Date.now() / 1000);
  const encode = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const unsigned = encode({ alg: "RS256", kid: keyId }) + "." + encode({
    iss: issuer, aud: process.env.AUTH_GOOGLE_ID, iat: now, exp: now + 300,
    name: "Assessment fixture", ...profile,
  });
  return unsigned + "." + createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url");
}

globalThis.fetch = async (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.origin === "https://project-board-fixture.invalid" && url.pathname === "/pipeline") {
    return json(projectBoardPipeline(JSON.parse(options.body)));
  }
  if (url.origin === "https://api.anthropic.com") throw new Error("Unexpected Anthropic request in local tests");
  if (url.origin === "https://api.github.com") {
    const headers = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (headers.get("authorization") !== `Bearer ${process.env.GH_DISPATCH_TOKEN}`) {
      return Response.json({ message: "Test credential required" }, { status: 401 });
    }
    if (url.pathname === "/rate_limit") {
      return json({ resources: { core: { limit: 5000, remaining: 4999, reset: Math.floor(Date.now() / 1000) + 3600 } } });
    }
    if (url.pathname === "/search/issues") {
      if (url.searchParams.get("page") === "2") {
        return json({ items: [{ title: "Second pending review", html_url: "https://github.com/assessment-fixture/board/pull/43" }] });
      }
      if (!url.searchParams.get("q")?.includes("review-requested:")) return json({ incomplete_results: true });
      return Response.json({ items: [
        { title: "Pending review", html_url: "https://github.com/assessment-fixture/board/pull/42" },
        { title: "Outside the portal", html_url: "https://github.com/different/private/pull/1" },
      ] }, { headers: { Link: '<https://api.github.com/search/issues?page=2>; rel="next"' } });
    }
    if (url.pathname === "/repos/assessment-fixture/board/issues") {
      if ((options?.method ?? "GET") === "POST") {
        const { title, body } = JSON.parse(options.body);
        if (title === "Retry fixture" || title.endsWith(": Retry fixture")) return Response.json({ message: "Retry with a new title" }, { status: 422 });
        const issue = { title, body, number: 10 + createdIssues.length, assignee: null, labels: [],
          updated_at: new Date().toISOString(),
          html_url: "https://github.com/assessment-fixture/board/issues/" + (10 + createdIssues.length) };
        createdIssues.push(issue);
        if (title === "Response lost fixture" || title.endsWith(": Response lost fixture")) throw new Error("Fixture drops the response after recording the issue");
        return Response.json(issue, { status: 201 });
      }
      if (url.searchParams.get("page") === "2") {
        return json([{ number: 2, title: "Issue on second page", html_url: "https://github.com/assessment-fixture/board/issues/2",
          updated_at: new Date().toISOString(), assignee: null, labels: [] }]);
      }
      const items = [{
        number: 1, title: "Standard dashboard task fixture",
        html_url: "https://github.com/assessment-fixture/board/issues/1",
        updated_at: new Date().toISOString(), assignee: null, labels: [],
      }, ...createdIssues];
      return Response.json(items, { headers: {
        Link: '<https://api.github.com/repos/assessment-fixture/board/issues?state=open&per_page=100&page=2>; rel="next"',
      } });
    }
    if (url.pathname === "/repos/assessment-fixture/board/actions/workflows/agent-run.yml/dispatches") {
      return new Response(null, { status: 204 });
    }
    const repoPath = "/repos/assessment-fixture/board";
    const repoUrl = "https://github.com/assessment-fixture/board";
    if (url.pathname === repoPath + "/branches") return json([{ name: "task/1/fixture" }]);
    if (url.pathname === repoPath + "/issues/1") {
      return json({ number: 1, title: "Standard dashboard task fixture", body: "Test issue", state: "open",
        html_url: repoUrl + "/issues/1", assignee: { login: "fixture-member" }, labels: [] });
    }
    if (url.pathname === repoPath + "/issues/1/comments" || url.pathname === repoPath + "/pulls/42/reviews") return json([]);
    const pull = { number: 42, html_url: repoUrl + "/pull/42", head: { sha: "fixture" } };
    if (url.pathname === repoPath + "/pulls") return json([pull]);
    if (url.pathname === repoPath + "/pulls/42") return json(pull);
    if (url.pathname === repoPath + "/commits/fixture/check-runs") return json({ check_runs: [
      { id: 42, name: "Unit tests", conclusion: "failure", details_url: repoUrl + "/actions/runs/42" },
      { id: 43, name: "Build", conclusion: "success" },
    ] });
    throw new Error("Unexpected GitHub fixture request: " + url.pathname);
  }
  if (url.origin !== issuer) return fetchLive(input, options);
  if (url.pathname === "/.well-known/openid-configuration") return json(discovery);
  if (url.pathname === "/assessment-test/jwks") return json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: keyId, alg: "RS256" }] });
  if (url.pathname === "/assessment-test/userinfo") {
    const token = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined))
      .get("authorization")?.replace(/^Bearer /, "");
    return json({ name: "Assessment fixture", ...JSON.parse(Buffer.from(token ?? "", "base64url").toString()) });
  }
  if (url.pathname === "/assessment-test/token") {
    const body = options?.body ?? (input instanceof Request ? await input.text() : "");
    const fields = new URLSearchParams(body);
    if (!fields.get("code_verifier")) return json({ error: "missing_pkce_verifier" });
    const code = fields.get("code") ?? "";
    const profile = JSON.parse(Buffer.from(code, "base64url").toString());
    return json({ access_token: code, token_type: "Bearer", expires_in: 300, id_token: idToken(profile) });
  }
  throw new Error("Unexpected Google fixture request: " + url.pathname);
};
