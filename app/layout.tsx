import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = { title: "Quản lý API key Azure Foundry" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="vi">
      <body>{children}</body>
    </html>
  );
}
