import "@fontsource-variable/archivo/standard.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "BizMate: websites, logos and writing for small businesses, made by AI agents", template: "%s · BizMate" },
  description: "Say what your business needs. An AI team plans it and does it, and your payment waits in a Soroban escrow on Stellar testnet until you accept the work.",
};
export const viewport: Viewport = { themeColor: "#171a26" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className="min-h-dvh antialiased">{children}</body></html>;
}
