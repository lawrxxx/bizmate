import Link from "next/link";
import { Approve } from "@/components/passkey/approve";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/utils";
import { maybe, serviceDb } from "@/server/db";
import { emailOn, passkeysReady } from "@/server/env";
import { activeKeys, pendingRecovery } from "@/server/passkeys/keys";

/** Things about the account that shouldn't wait: someone recovering it, or no way back in. */
export async function AccountNotices({ userId, email }: { userId: string; email?: string }) {
  if (!passkeysReady()) return null;
  const [keys, recovery, backup] = await Promise.all([
    activeKeys(userId), pendingRecovery(userId), maybe(serviceDb().from("recovery_emails").select("user_id").eq("user_id", userId).maybeSingle()),
  ]);
  if (recovery) return (
    <section role="alert" className="sheet sheet-pink mb-7 flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="max-w-2xl"><h2 className="text-xl">Someone is trying to recover this account</h2><p className="mt-1">They used your recovery email. Their new passkey starts working after {formatTime(recovery.ready_at)} UTC. If this isn&apos;t you, stop it now.</p></div>
      <Approve ask={{ kind: "stop_recovery" }} by="passkey" trigger={<Button variant="destructive">Stop it</Button>} title="Stop this recovery" text="The new passkey will never work, and your account stays as it is. Check that nobody else can read your recovery email too." confirm="Stop the recovery" />
    </section>
  );
  const note = !keys.length ? { text: "You can now sign in and approve payments with a passkey instead of your password.", href: "/app/settings#passkeys", link: "Set one up" }
    : keys.length === 1 && !backup && email?.endsWith(".invalid") ? !emailOn() ? { text: "You have one passkey. If you lose it, we can't let you back in, so add a second one on another device.", href: "/app/settings#passkeys", link: "Add a passkey" }
    : { text: "You have one passkey and no recovery email. If you lose that device, we can't let you back in.", href: "/app/settings#recovery", link: "Add a recovery email" } : null;
  return note && <p className="sheet mb-7 px-5 py-3">{note.text} <Link className="link" href={note.href}>{note.link}</Link></p>;
}
