import type { Metadata } from "next";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/barlow-condensed/latin-800-italic.css";
import "./style.css";

export const metadata: Metadata = {
  title: "Match schedule · MDVT 2026",
  description:
    "Division schedules and referee assignments for the Minnesota Desi Volleyball Tournament.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
