import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { OfflineReady } from "@/site/OfflineReady";
import { siteOrigin } from "@/site/address";
import { FULL_NAME } from "@/state/brand";
import { KEEP_INSTALL_PROMPT } from "@/state/install";
import "./globals.css";

const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-geist-sans",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin(process.env.NEXT_PUBLIC_SPACETIMEDB_URI)),
  title: FULL_NAME,
  description: "3D isometric animal soccer World Cup — pick your nation, play in their home arena.",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon-192.png", sizes: "192x192", type: "image/png" }],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: FULL_NAME },
};

export const viewport: Viewport = {
  themeColor: "#0c3b1d",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <script dangerouslySetInnerHTML={{ __html: KEEP_INSTALL_PROMPT }} />
        {children}
        <OfflineReady />
      </body>
    </html>
  );
}
