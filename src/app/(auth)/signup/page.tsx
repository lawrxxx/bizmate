import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { signUp } from "@/app/actions/account";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { DraftKeeper } from "@/components/draft-keeper";
import { NotOpenYet } from "@/components/not-open-yet";
import { FirstPasskey } from "@/components/passkey/sign-up";
import { appOrigin, emailOn, passkeysReady } from "@/server/env";

export const metadata: Metadata = { title: "Create a demo account" };
export default async function SignUp({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  const { request } = await searchParams;
  await cookies(); // always rendered per visit
  const passkeys = passkeysReady(), email = emailOn();
  const byEmail = (
    <ActionForm action={signUp} className="mt-5 grid gap-5">
      <TextField name="full_name" label="Your name" autoComplete="name" required />
      <TextField name="email" label="Email" type="email" autoComplete="email" required />
      <TextField name="password" label="Password" hint="At least 10 characters" type="password" autoComplete="new-password" minLength={10} required />
      <SubmitButton busy="Creating your account…" variant={passkeys ? "outline" : "default"}>Create account{passkeys && " with email"}</SubmitButton>
    </ActionForm>
  );
  return (
    <>
      <h1 className="text-3xl">Create a demo account</h1>
      {request && <><DraftKeeper value={request.slice(0, 1500)} /><p className="mt-3 text-pencil">We&apos;ve kept what you wrote. You can send it once you&apos;re in.</p></>}
      {passkeys ? (
        <>
          <p className="mt-3">There&apos;s no password or wallet to set up. You sign in the way you unlock this device, and your passkey controls a new smart account on Stellar testnet. Any name will do.</p>
          <div className="mt-7"><FirstPasskey origin={appOrigin()} mode="signup" email={email} /></div>
          {email && <details className="mt-7 border-t border-rule pt-5"><summary className="link w-fit">Use email and password instead</summary>{byEmail}</details>}
        </>
      ) : email ? byEmail : <NotOpenYet />}
      <p className="mt-7 border-t border-rule pt-5">Already have an account? <Link className="link" href="/login">Sign in</Link></p>
    </>
  );
}
