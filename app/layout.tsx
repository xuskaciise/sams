import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { BrandCursor } from "@/components/brand-cursor";
import { Toaster } from "@/components/ui/sonner";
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
  title: "SAMS",
  description: "Student Assessment Management System",
  icons: {
    icon: "/siu_logo.png",
    shortcut: "/siu_logo.png",
    apple: "/siu_logo.png",
  },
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
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        {children}
        <Toaster />
        <BrandCursor />
      </body>
    </html>
  );
}
