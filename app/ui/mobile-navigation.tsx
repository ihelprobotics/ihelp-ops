"use client";

import { useRef, type ReactNode } from "react";

export default function MobileNavigation({ current, children }: { current: string; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);

  function closeMenu() {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }
  }

  return (
    <details ref={menu} className="mobile-navigation" onKeyDown={(event) => {
      if (event.key === "Escape" && menu.current?.open) closeMenu();
    }}>
      <summary className="portal-menu-trigger">
        <span className="menu-lines" aria-hidden="true" />
        <span>Menu</span>
        <span className="menu-chevron" aria-hidden="true" />
      </summary>
      <nav className="mobile-nav-links" aria-label="Main navigation" onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a") &&
            !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) closeMenu();
      }}>
        <p>Current page <strong>{current}</strong></p>
        {children}
      </nav>
    </details>
  );
}
