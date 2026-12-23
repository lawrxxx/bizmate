import type { Metadata } from "next";
import Link from "next/link";
import { signIn } from "@/app/actions/account";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";

export const metadata: Metadata = { title: "Sign in" };
export default async function Login({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const { problem } = await searchParams;
  return (
    <>
      <h1 className="text-3xl">Sign in</h1>
      {problem === "link" && <p className="mt-3 font-semibold text-red">That link has expired or was already used. Sign in, or ask for a new one.</p>}
      <ActionForm action={signIn} className="mt-6 grid gap-5">
        <TextField name="email" label="Email" type="email" autoComplete="email" required />
        <TextField name="password" label="Password" type="password" autoComplete="current-password" required />
        <SubmitButton busy="Signing in…">Sign in</SubmitButton>
      </ActionForm>
      <p className="mt-6 flex flex-wrap justify-between gap-2"><Link className="link" href="/signup">Create an account</Link><Link className="link" href="/forgot">Forgot your password?</Link></p>
    </>
  );
}
