import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Recover } from "@/components/passkey/recover";
import { appOrigin, emailOn, passkeysReady } from "@/server/env";

export const metadata: Metadata = { title: "Lost your passkey" };
export default async function RecoverPage() {
  await cookies(); // always rendered per visit
  if (!passkeysReady()) redirect(emailOn() ? "/forgot" : "/login");
  return (
    <>
      <h1 className="text-3xl">Lost your passkey?</h1>
      <p className="mt-3 mb-7 text-pencil">First check your other devices. If your passkey is backed up, it may be on your new phone or computer already.</p>
      {emailOn() ? <Recover origin={appOrigin()} /> : (
        <div className="grid gap-4">
          <p><strong>If you added a second passkey,</strong> sign in on that device. Then remove the lost one in Settings.</p>
          <p><strong>If you had only one and it&apos;s gone,</strong> we can&apos;t let you back in. Only your passkey can open your account, and we don&apos;t keep a copy.</p>
        </div>
      )}
      <p className="mt-7 border-t border-rule pt-5"><Link className="link" href="/login">Back to sign in</Link></p>
    </>
  );
}
