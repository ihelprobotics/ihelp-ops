import "./ui/theme.css";
import { Suspense } from "react";
import NavigationProgress from "./ui/navigation-progress";

export const metadata = { title: "iHelp Ops", description: "Humans and agents, one board" };

const restoreAppearance = `try {
  var preference = localStorage.getItem("ihelp-theme");
  if (preference === "dark" || preference === "light") document.documentElement.dataset.theme = preference;
} catch {}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: restoreAppearance }} /></head>
      <body>
        <Suspense fallback={null}><NavigationProgress /></Suspense>
        {children}
      </body>
    </html>
  );
}
