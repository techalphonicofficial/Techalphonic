import type { Metadata } from "next";
import { Bricolage_Grotesque, Plus_Jakarta_Sans } from "next/font/google";
import { Footer } from "@/components/layout/Footer";
import { Suspense } from "react";
import { Header, HeaderWithPathname } from "@/components/layout/Header";
import { FloatingActions, Overlays } from "@/components/runtime/Overlays";
import { RawHtml } from "@/components/runtime/RawHtml";
import { Runtime } from "@/components/runtime/Runtime";
import { SiteProvider } from "@/components/runtime/site-context";
import { getLayout, SITE_URL } from "@/lib/api";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
const bricolage = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-bricolage", display: "swap", axes: ["opsz"] });

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getLayout();
  const favUrl = settings.favicon?.srcset?.split(" ")[0] || settings.favicon?.webp || settings.favicon?.url;
  return {
    metadataBase: new URL(SITE_URL),
    icons: favUrl ? { icon: favUrl, apple: favUrl } : undefined,
    verification: settings.gsc_verification ? { google: settings.gsc_verification } : undefined,
  };
}

const HEX = /^#[0-9a-f]{6}$/i;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const layout = await getLayout();
  const s = layout.settings;
  const colors = `:root{--brand-primary:${HEX.test(s.primary_color ?? "") ? s.primary_color : "#167B8B"};--brand-secondary:${HEX.test(s.secondary_color ?? "") ? s.secondary_color : "#53AFBE"};--brand-accent:${HEX.test(s.accent_color ?? "") ? s.accent_color : "#FEB449"}}`;

  return (
    // suppressHydrationWarning: the inline script below adds the "js" class before React hydrates.
    <html lang="en-IN" data-scroll-behavior="smooth" className={`${jakarta.variable} ${bricolage.variable}`} suppressHydrationWarning>
      <head>
        <meta name="theme-color" content="#ffffff" />
        <style dangerouslySetInnerHTML={{ __html: colors }} />
      </head>
      {/* suppressHydrationWarning: browser extensions add their own attributes to <body> before React hydrates. */}
      <body className="min-h-screen bg-white" suppressHydrationWarning>
        {s.gtm_id && (
          <noscript>
            <iframe src={`https://www.googletagmanager.com/ns.html?id=${encodeURIComponent(s.gtm_id)}`} height="0" width="0" style={{ display: "none", visibility: "hidden" }} />
          </noscript>
        )}
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-white">
          Skip to content
        </a>
        <SiteProvider layout={layout}>
          {/* Fallback = the same header without the active-link state (only seen on dynamic routes like /search). */}
          <Suspense fallback={<Header pathname="" />}>
            <HeaderWithPathname />
          </Suspense>
          <main id="main">{children}</main>
          <Footer layout={layout} />
          <FloatingActions />
          <Overlays />
          <Runtime />
          <RawHtml html={s.head_scripts} target="head" />
          <RawHtml html={s.body_scripts} target="body" />
        </SiteProvider>
      </body>
    </html>
  );
}
