"use client";

import { useEffect } from "react";

const lastRefreshKey = "ihelp-ops-session-refresh";
const hour = 60 * 60 * 1000;

export default function SessionRefresh() {
  useEffect(() => {
    let lastRefresh = 0;
    let refreshing = false;
    const lifetime = new AbortController();

    function stopOnSignOut(event: SubmitEvent) {
      if (event.target instanceof HTMLFormElement && event.target.dataset.portalDestination === "/login") {
        lifetime.abort();
      }
    }

    async function refresh() {
      if (document.visibilityState !== "visible" || refreshing || lifetime.signal.aborted) return;
      try {
        lastRefresh = Math.max(lastRefresh, Number(localStorage.getItem(lastRefreshKey)) || 0);
      } catch { /* The in-memory timestamp still limits requests in this tab. */ }
      if (Date.now() - lastRefresh < hour) return;

      refreshing = true;
      try {
        const response = await fetch("/api/auth/session", {
          signal: AbortSignal.any([lifetime.signal, AbortSignal.timeout(10_000)]),
        });
        const session = await response.json();
        if (response.ok && session?.user?.access && !session.user.accessUnavailable) {
          lastRefresh = Date.now();
          localStorage.setItem(lastRefreshKey, String(lastRefresh));
        }
      } catch { /* Retry at the next scheduled check if the account service is unavailable. */ }
      finally { refreshing = false; }
    }

    const first = window.setTimeout(refresh, 30_000);
    const periodic = window.setInterval(refresh, hour);
    document.addEventListener("submit", stopOnSignOut, true);
    return () => {
      lifetime.abort();
      window.clearTimeout(first);
      window.clearInterval(periodic);
      document.removeEventListener("submit", stopOnSignOut, true);
    };
  }, []);

  return null;
}
