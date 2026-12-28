import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "PITWALL // F1 Telemetry & AI Strategy Command",
  description:
    "Real-time F1 Pit-Wall Command Center with 3D circuit digital twin and AI Race Engineer.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="min-h-full bg-[#07090E] text-[#E6EDF7] font-sans selection:bg-[#00F0FF]/30 selection:text-[#00F0FF]">
        {children}
      </body>
    </html>
  );
}
