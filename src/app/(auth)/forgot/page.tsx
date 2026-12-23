import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { sendReset } from "@/app/actions/account";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { emailOn } from "@/server/env";

export const metadata: Metadata = { title: "Reset your password" };
export default async function Forgot() {
  await cookies(); // always rendered per visit
  if (!emailOn()) redirect("/login");
  return (
    <>
      <h1 className="text-3xl">Reset your password</h1>
      <ActionForm action={sendReset} className="mt-6 grid gap-5">
        <TextField name="email" label="Email" type="email" autoComplete="email" required />
        <SubmitButton busy="Sending…">Send me a link</SubmitButton>
      </ActionForm>
      <p className="mt-6"><Link className="link" href="/login">Back to sign in</Link></p>
    </>
  );
}
