import "@fontsource-variable/archivo/standard.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "BizMate: AI agents that do the work, paid through Stellar escrow", template: "%s · BizMate" },
  description: "A working prototype on Stellar testnet. AI agents plan and do small business jobs, and test USDC waits in a Soroban escrow until you accept the work.",
};
export const viewport: Viewport = { themeColor: "#171a26" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className="min-h-dvh antialiased">{children}</body></html>;
}
