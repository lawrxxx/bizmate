import Link from "next/link";
import { signOut } from "@/app/actions/account";
import { AccountNotices } from "@/components/account-notices";
import { Logo } from "@/components/brand";
import { NavLinks } from "@/components/nav-links";
import { TestnetLabel } from "@/components/testnet";
import { Button } from "@/components/ui/button";
import { getStaffRole, requireBusiness } from "@/server/auth";

export const dynamic = "force-dynamic";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user, business } = await requireBusiness();
  const staff = await getStaffRole();
  return (
    <>
      <header className="border-b border-rule bg-paper">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-7 px-5 pt-2 md:flex-nowrap md:pt-0">
          <div className="md:py-2.5"><Logo href="/app" /></div>
          <nav aria-label="Main" className="order-3 flex w-full gap-6 overflow-x-auto md:order-none md:w-auto md:flex-1">
            <NavLinks links={[{ href: "/app", label: "Jobs", exact: true }, { href: "/app/payments", label: "Payments" }, { href: "/app/settings", label: "Settings" },
              ...(staff ? [{ href: "/admin", label: "Staff area" }] : [])]} />
          </nav>
          <span className="ml-auto hidden max-w-64 truncate text-pencil lg:block">{business.name}</span>
          <TestnetLabel className="ml-auto hidden sm:inline-flex lg:ml-0" />
          <form action={signOut} className="ml-auto sm:ml-0"><Button variant="ghost" size="link" type="submit">Sign out</Button></form>
          <Button asChild size="sm" className="ml-3 min-h-11 md:ml-0"><Link href="/app/new">New job</Link></Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-5 py-8 sm:py-10"><AccountNotices userId={user.id} email={user.email} />{children}</main>
    </>
  );
}
