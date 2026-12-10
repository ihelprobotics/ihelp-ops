export function storageUploadOrigin(value) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.protocol === "https:" || (loopback && url.protocol === "http:")) return url.origin;
  } catch {
    // The assessment API reports invalid storage configuration when used.
  }
  return undefined;
}

// Dev's bundler uses eval. Inline scripts and styles are used by the App Router.
export function contentSecurityPolicy(uploadOrigin) {
  const development = process.env.NODE_ENV !== "production";
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'" + (development ? " 'unsafe-eval'" : ""),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https://avatars.githubusercontent.com https://lh3.googleusercontent.com",
    "font-src 'self' data:",
    "connect-src 'self'" + (uploadOrigin ? " " + uploadOrigin : ""),
    "form-action 'self' https://accounts.google.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}
