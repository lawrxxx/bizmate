"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function NavLinks({ links, invert }: { links: { href: string; label: string; exact?: boolean }[]; invert?: boolean }) {
  const path = usePathname();
  return links.map((l) => {
    const on = l.exact ? path === l.href || path.startsWith(`${l.href}/jobs`) : path.startsWith(l.href);
    return (
      <Link key={l.href} href={l.href} aria-current={on ? "page" : undefined}
        className={cn("inline-flex min-h-11 items-center border-y-[3px] border-transparent px-1 md:min-h-16 font-semibold whitespace-nowrap hover:border-b-rule",
          on && (invert ? "border-b-yellow hover:border-b-yellow" : "border-b-ink hover:border-b-ink"))}>
        {l.label}
      </Link>
    );
  });
}
