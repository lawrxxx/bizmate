import { cn } from "@/lib/utils";

const tones = {
  blue: "bg-pen-wash text-pen-dark border-pen/30", yellow: "bg-yellow text-ink border-yellow-edge", green: "bg-green-wash text-green border-green/30",
  red: "bg-pink text-red border-pink-edge", grey: "bg-desk text-pencil border-rule",
};
export function Badge({ tone = "grey", className, children }: { tone?: keyof typeof tones; className?: string; children: React.ReactNode }) {
  return <span data-slot="badge" className={cn("inline-flex items-center rounded-sheet border px-2 py-0.5 text-sm font-semibold whitespace-nowrap", tones[tone], className)}>{children}</span>;
}
