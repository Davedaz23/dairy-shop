import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "sweetalert2/dist/sweetalert2.min.css";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Dairy Shop",
  description: "Order fresh milk, yogurt and cheese with an AI shopping assistant, delivered to your door.",
  applicationName: "Dairy Shop",
};
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#2f7d46",
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
