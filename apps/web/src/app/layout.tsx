import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { MotionProvider } from "@/components/MotionProvider";
import { Navbar } from "@/components/Navbar";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Krikbuzz Live — Real-Time Cricket Match Centre",
  description:
    "Premium real-time cricket broadcast centre with deterministic live scoring, ball-by-ball replay, over predictions, moderated fan chat, and grounded AI Q&A.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="min-h-screen bg-[#07111F] font-sans text-slate-100 antialiased">
        <MotionProvider>
          <Navbar />
          <div className="pb-20 md:pb-8">{children}</div>
        </MotionProvider>
      </body>
    </html>
  );
}
