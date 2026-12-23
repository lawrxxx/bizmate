import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Recover } from "@/components/passkey/recover";
import { appOrigin, passkeysReady } from "@/server/env";

export const metadata: Metadata = { title: "Lost your passkey" };
export default async function RecoverPage() {
  await cookies(); // always rendered per visit
  if (!passkeysReady()) redirect("/forgot");
  return (
    <>
      <h1 className="text-3xl">Lost your passkey?</h1>
      <p className="mt-3 mb-7 text-pencil">First check your other devices. If your passkey is backed up, it may be on your new phone or computer already.</p>
      <Recover origin={appOrigin()} />
      <p className="mt-7 border-t border-rule pt-5"><Link className="link" href="/login">Back to sign in</Link></p>
    </>
  );
}
