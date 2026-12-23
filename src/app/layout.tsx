import "@fontsource-variable/archivo/standard.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: { default: "BizMate: get your business to-do list done", template: "%s · BizMate" },
  description: "Tell us what your small business needs. Research, writing, design and websites, at a fixed price you only release when you're happy.",
};
export const viewport: Viewport = { themeColor: "#171a26" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className="min-h-dvh antialiased">{children}</body></html>;
}
