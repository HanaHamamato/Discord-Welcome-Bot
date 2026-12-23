import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Discord Welcome System Console",
  description:
    "Fullstack Discord Welcome System with slash commands, interactive configuration panel, persistent images, and member join handling.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#1E1F22] text-[#DBDEE1] antialiased">
        {children}
      </body>
    </html>
  );
}
