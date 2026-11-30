import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { UndoProvider } from "@/components/UndoToast";
import { ServerStatusProvider } from "@/components/ServerStatus";
import { ConfirmProvider } from "@/components/ConfirmDialog";
import { THEME_INIT_SCRIPT } from "@/lib/theme";
import { DESCRIPTION } from "@/lib/brand";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

// The Content Security Policy carries a nonce that is new for every request
// (src/proxy.ts), and Next.js can only stamp it on a page rendered per
// request, so no page is prerendered.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: {
    default: "InfiniAIBook — self-hosted research notebook",
    template: "%s — InfiniAIBook",
  },
  description: DESCRIPTION,
  openGraph: {
    type: "website",
    siteName: "InfiniAIBook",
    title: "InfiniAIBook — self-hosted research notebook",
    description: DESCRIPTION,
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions commonly inject attributes onto <html> and <body>
    // before React hydrates, which otherwise reports a mismatch. This only
    // suppresses warnings for these two elements' own attributes, not for
    // anything rendered inside them.
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Sets data-theme before first paint so there is no flash of the wrong theme. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
        suppressHydrationWarning
      >
        <ServerStatusProvider>
          <UndoProvider>
            <ConfirmProvider>{children}</ConfirmProvider>
          </UndoProvider>
        </ServerStatusProvider>
      </body>
    </html>
  );
}
