import { AssessmentError } from "./assessment-model";
import { storageUploadOrigin } from "@/lib/content-security-policy.mjs";

const BUCKET = "assessment-materials";

function storageConfig() {
  const base = storageUploadOrigin(process.env.SUPABASE_URL);
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) {
    throw new AssessmentError("Check the Supabase project URL and server service-role key for assessment files.", 503);
  }
  return {
    url: `${base}/storage/v1`,
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  };
}

async function storageFetch(action: string, object: string, payload?: object) {
  const config = storageConfig();
  const destination = `${config.url}/object/${action}/${BUCKET}/${object}`;
  let response: Response;
  try {
    response = await fetch(destination, {
      method: payload ? "POST" : "GET",
      headers: { ...config.headers, ...(payload ? { "Content-Type": "application/json" } : {}) },
      body: payload ? JSON.stringify(payload) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new AssessmentError("The file store is unavailable. Check the Supabase Storage connection and try again.", 503);
  }
  return { response, base: config.url };
}

async function storageRequest(action: string, object: string, options: { payload?: object; missingOk?: boolean } = {}) {
  const { response, base } = await storageFetch(action, object, options.payload);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const code = data?.code ?? data?.error;
    const objectMissing = code === "NoSuchKey" ||
      ((response.status === 404 || String(data?.statusCode) === "404") && /^object not found[.!]?$/i.test(data?.message ?? ""));
    if (options.missingOk && objectMissing) return null;
    throw new AssessmentError(
      `Assessment Storage returned HTTP ${response.status}. Check the private assessment-materials bucket and server key.`, 503);
  }
  if (!data) throw new AssessmentError("The assessment file store returned an invalid response.", 503);
  return { data, base };
}

export async function assessmentStoredFile(object: string) {
  const result = await storageRequest("info", object, { missingOk: true });
  return result ? { size: result.data.size, type: result.data.content_type } : null;
}

export async function assessmentUploadUrl(object: string): Promise<string> {
  const result = await storageRequest("upload/sign", object, { payload: {} });
  const path = result?.data.url;
  if (!result || typeof path !== "string" || !path.startsWith("/object/upload/sign/")) {
    throw new AssessmentError("The file store did not return an assessment upload URL.", 503);
  }
  return result.base + path;
}

export async function openAssessmentFile(object: string): Promise<Response> {
  const { response } = await storageFetch("authenticated", object);
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new AssessmentError(
      `Could not open the assessment file (Storage HTTP ${response.status}). Check the private bucket and file.`, 503);
  }
  return response;
}

export async function removeAssessmentFiles(prefixes: string[]) {
  if (!prefixes.length) return;
  const { url, headers } = storageConfig();
  const response = await fetch(`${url}/object/${BUCKET}`, {
    method: "DELETE",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new AssessmentError("The draft files could not be removed from Storage. Try again.", 503);
}
