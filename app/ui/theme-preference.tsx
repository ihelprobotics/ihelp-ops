"use client";

import { useSyncExternalStore } from "react";

const themeKey = "ihelp-theme";
const changeEvent = "ihelp-theme-change";
type Theme = "system" | "light" | "dark";

function currentTheme(): Theme {
  const theme = document.documentElement.dataset.theme;
  return theme === "light" || theme === "dark" ? theme : "system";
}

function subscribe(listener: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== themeKey && event.key !== null) return;
    applyTheme(event.newValue);
    listener();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, listener);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, listener);
  };
}

function applyTheme(theme: string | null) {
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
}

export default function ThemePreference() {
  const theme = useSyncExternalStore(subscribe, currentTheme, () => "system");
  return (
    <label className="theme-preference">
      Appearance
      <select value={theme} onChange={(event) => {
        const choice = event.target.value;
        applyTheme(choice);
        try { window.localStorage.setItem(themeKey, choice); } catch { /* Apply for this page if storage is unavailable. */ }
        window.dispatchEvent(new Event(changeEvent));
      }}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
