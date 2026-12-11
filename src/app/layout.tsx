import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Geist, Geist_Mono, Noto_Color_Emoji } from "next/font/google";
import Script from "next/script";
import { PwaRegistrar } from "@/components/PwaManager";
import {
  PWA_SPLASH_BOOT_SCRIPT,
  PwaSplashController,
  PwaSplashMarkup,
} from "@/components/PwaSplash";
import { readBoardSettings } from "@/lib/board-settings-store";
import { themeMetaColor } from "@/lib/mobile-nav";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

const notoEmoji = Noto_Color_Emoji({
  variable: "--font-noto-emoji",
  weight: "400",
  subsets: ["emoji"],
  preload: false,
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "FamilyBoard",
  applicationName: "FamilyBoard",
  description:
    "Family calendar, smart home controls, shared todos, wiki, and assistant.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "FamilyBoard",
  },
  formatDetection: {
    telephone: false,
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export async function generateViewport(): Promise<Viewport> {
  await connection();
  const { theme } = await readBoardSettings();
  return {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    interactiveWidget: "resizes-content",
    colorScheme: "dark",
    themeColor: themeMetaColor(theme),
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  await connection();
  const { theme } = await readBoardSettings();
  return (
    <html
      lang="en"
      data-theme={theme}
      className={`${geistSans.variable} ${geistMono.variable} ${notoEmoji.variable} h-full antialiased`}
    >
      <body className="flex min-h-dvh flex-col bg-slate-950 text-slate-100">
        <Script
          id="fb-pwa-splash-boot"
          strategy="beforeInteractive"
          dangerouslySetInnerHTML={{ __html: PWA_SPLASH_BOOT_SCRIPT }}
        />
        <PwaSplashMarkup />
        <PwaSplashController />
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
