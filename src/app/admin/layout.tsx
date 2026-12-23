import { Logo } from "@/components/brand";
import { NavLinks } from "@/components/nav-links";
import { requireStaff } from "@/server/auth";
import { isInternalEmail } from "@/server/passkeys/flows";

export const dynamic = "force-dynamic";
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, role } = await requireStaff();
  return (
    <>
      <header className="bg-ink text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-7 px-5 pt-1 md:flex-nowrap">
          <Logo href="/admin" invert />
          <nav aria-label="Staff" className="order-3 flex w-full gap-6 overflow-x-auto md:order-none md:w-auto md:flex-1 md:self-end">
            <NavLinks invert links={[{ href: "/admin", label: "Jobs", exact: true }, { href: "/admin/team", label: "Agents and errors" }, { href: "/admin/money", label: "Money" }, { href: "/app", label: "Customer view" }]} />
          </nav>
          <span className="ml-auto text-sm text-white/75">{isInternalEmail(user.email) ? "Signed in" : user.email}, {role}. Prototype on Stellar testnet</span>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-5 py-8">{children}</main>
    </>
  );
}
