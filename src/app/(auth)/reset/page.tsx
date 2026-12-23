import type { Metadata } from "next";
import Link from "next/link";
import { setPassword } from "@/app/actions/account";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { requireUser } from "@/server/auth";

// Depends on who is signed in, so never build it ahead of time.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Choose a new password" };
export default async function Reset() {
  await requireUser();
  return (
    <>
      <h1 className="text-3xl">Choose a new password</h1>
      <ActionForm action={setPassword} className="mt-6 grid gap-5">
        <TextField name="password" label="New password" hint="At least 10 characters" type="password" autoComplete="new-password" minLength={10} required />
        <SubmitButton>Save password</SubmitButton>
      </ActionForm>
      <p className="mt-6"><Link className="link" href="/app">Go to your jobs</Link></p>
    </>
  );
}
