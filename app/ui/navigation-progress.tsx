"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { LoadingIndicator } from "./loading-indicator";

const navigationEvent = "portal-navigation-start";

export function announceNavigation(href: string) {
  window.dispatchEvent(new CustomEvent(navigationEvent, { detail: href }));
}

export default function NavigationProgress() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const indicator = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const panel = indicator.current;
    if (!panel) return;
    let timeout: number | undefined;

    function clear() {
      window.clearTimeout(timeout);
      indicator.current?.setAttribute("hidden", "");
    }

    function start(url: URL) {
      if (url.origin !== window.location.origin || url.pathname.startsWith("/api/")) return;
      if (url.pathname === pathname && url.searchParams.toString() === query) return;
      clear();
      indicator.current?.removeAttribute("hidden");
      timeout = window.setTimeout(clear, 30_000);
    }

    function onClick(event: MouseEvent) {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.hasAttribute("download") || (link.target && link.target !== "_self")) return;
      start(new URL(link.href));
    }

    function onNavigation(event: Event) {
      const href = (event as CustomEvent<string>).detail;
      start(new URL(href, window.location.href));
    }

    function onSubmit(event: SubmitEvent) {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || (form.target && form.target !== "_self")) return;
      if (form.dataset.portalDestination) {
        start(new URL(form.dataset.portalDestination, window.location.href));
      } else if (form.method === "get" && form.hasAttribute("action")) {
        const destination = new URL(form.action);
        const fields = new FormData(form, event.submitter);
        destination.search = new URLSearchParams(Array.from(fields, ([name, value]) =>
          [name, typeof value === "string" ? value : value.name])).toString();
        start(destination);
      }
    }

    const onHistory = () => start(new URL(window.location.href));
    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener(navigationEvent, onNavigation);
    window.addEventListener("pageshow", clear);
    window.addEventListener("popstate", onHistory);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener(navigationEvent, onNavigation);
      window.removeEventListener("pageshow", clear);
      window.removeEventListener("popstate", onHistory);
      clear();
    };
  }, [pathname, query]);

  return <div ref={indicator} className="navigation-progress" hidden>
    <LoadingIndicator label="Loading page…" />
  </div>;
}
