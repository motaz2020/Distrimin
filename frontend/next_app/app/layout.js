import "./globals.css";
import AppShell from "../components/AppShell";

export const metadata = {
  title: "DistriMind Console",
  description: "AI-powered FMCG distribution and retail management platform",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
