// Follow the appearance already selected in the Ops account menu.
function applyPortalAppearance() {
  let choice;
  try { choice = localStorage.getItem("ihelp-theme"); } catch {}
  const dark = choice === "dark" || (choice !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
applyPortalAppearance();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyPortalAppearance);
window.addEventListener("storage", applyPortalAppearance);

document.addEventListener("DOMContentLoaded", () => {
  const bar = document.querySelector(".topbar");
  if (!bar) return;
  const account = document.createElement("details");
  account.className = "project-account";
  account.innerHTML = '<summary class="btn">Account</summary><div class="project-account-panel"><label>Appearance<select class="field" aria-label="Appearance"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label><button class="btn" type="button">Sign out</button><p role="status" class="small"></p></div>';
  const select = account.querySelector("select");
  try { select.value = localStorage.getItem("ihelp-theme") || "system"; } catch {}
  select.onchange = () => {
    try { localStorage.setItem("ihelp-theme", select.value); } catch {}
    applyPortalAppearance();
  };
  const button = account.querySelector("button");
  button.onclick = async () => {
    const status = account.querySelector("p");
    if (typeof queue !== "undefined" && (queue.length || inflight)) {
      status.textContent = "Wait for your project edits to save before signing out.";
      return;
    }
    button.disabled = true;
    try {
      const challenge = await fetch("/api/auth/csrf", { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (!challenge.ok) throw new Error("Could not check the current session.");
      const { csrfToken } = await challenge.json();
      const result = await fetch("/api/auth/signout", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Auth-Return-Redirect": "1" },
        body: new URLSearchParams({ csrfToken, callbackUrl: "/login" }), signal: AbortSignal.timeout(10000) });
      if (!result.ok) throw new Error("Could not sign out. Try again.");
      location.assign("/login");
    } catch (error) { status.textContent = error.message; button.disabled = false; }
  };
  bar.appendChild(account);
});
