import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { signIn } from "@/app/actions/account";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { NotOpenYet } from "@/components/not-open-yet";
import { PasskeySignIn } from "@/components/passkey/sign-in";
import { appOrigin, emailOn, passkeysReady } from "@/server/env";

export const metadata: Metadata = { title: "Sign in" };
const PROBLEM: Record<string, string> = {
  link: "That link has expired or was already used. Sign in, or ask for a new one.",
  expired: "You've been signed out to keep your account safe. Sign in to carry on.",
  passkey: "This account uses a passkey, so email links don't open it. Sign in with your passkey.",
};

export default async function Login({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const { problem } = await searchParams;
  await cookies(); // always rendered per visit
  const passkeys = passkeysReady(), email = emailOn();
  const byEmail = (
    <>
      <ActionForm action={signIn} className="mt-5 grid gap-5">
        <TextField name="email" label="Email" type="email" autoComplete="email" required />
        <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
        <SubmitButton busy="Signing in…" variant={passkeys ? "outline" : "default"}>Sign in{passkeys && " with email"}</SubmitButton>
      </ActionForm>
      <p className="mt-4"><Link className="link" href="/forgot">Forgot your password?</Link></p>
    </>
  );
  return (
    <>
      <h1 className="text-3xl">Sign in</h1>
      {problem && PROBLEM[problem] && <p className="mt-3 font-semibold text-red">{PROBLEM[problem]}</p>}
      {passkeys ? (
        <>
          <div className="mt-8"><PasskeySignIn origin={appOrigin()} email={email} /></div>
          <p className="mt-4"><Link className="link" href="/recover">Lost your passkey?</Link></p>
          {email && <details className="mt-7 border-t border-rule pt-5"><summary className="link w-fit">Use email and password instead</summary>{byEmail}</details>}
        </>
      ) : email ? byEmail : <NotOpenYet />}
      <p className="mt-7 border-t border-rule pt-5">New here? <Link className="link" href="/signup">Create a demo account</Link></p>
    </>
  );
}
