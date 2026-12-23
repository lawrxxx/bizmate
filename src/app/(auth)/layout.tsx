import { BuiltOnStellar, Logo, TestStrip } from "@/components/brand";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <TestStrip />
      <main className="mx-auto max-w-md px-5 py-8">
        <Logo />
        <div className="sheet triplicate mt-8 mr-2.5 border-ink/60 p-6 sm:p-8">{children}</div>
        <BuiltOnStellar className="mt-8" />
      </main>
    </>
  );
}
