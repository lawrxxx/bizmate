import type { Metadata } from "next";
import { setPassword, updateBusiness, updateProfile } from "@/app/actions/account";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { BusinessFields } from "@/components/business-fields";
import { requireBusiness } from "@/server/auth";
import { must, userDb } from "@/server/db";

export const metadata: Metadata = { title: "Settings" };
function Part({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-5 border-t border-rule py-9 lg:grid-cols-[18rem_1fr]"><div><h2 className="text-2xl">{title}</h2><p className="mt-2 text-pencil">{text}</p></div><div className="sheet p-6">{children}</div></section>
  );
}

export default async function Settings() {
  const { user, business } = await requireBusiness();
  const profile = (await must((await userDb()).from("profiles").select("full_name").eq("id", user.id).single())) as { full_name: string };
  return (
    <>
      <h1 className="mb-7 text-4xl">Settings</h1>
      <Part title="Your business" text="We use these details in the work we do for you. Changes apply to new work.">
        <ActionForm action={updateBusiness} className="grid gap-5"><BusinessFields value={business} /><SubmitButton className="justify-self-start">Save business details</SubmitButton></ActionForm>
      </Part>
      <Part title="Your account" text={`You sign in with ${user.email}.`}>
        <ActionForm action={updateProfile} className="grid max-w-sm gap-5"><TextField name="full_name" label="Your name" defaultValue={profile.full_name} autoComplete="name" required /><SubmitButton className="justify-self-start">Save name</SubmitButton></ActionForm>
      </Part>
      <Part title="Password" text="Use something you don't use anywhere else.">
        <ActionForm action={setPassword} className="grid max-w-sm gap-5"><TextField name="password" label="New password" hint="At least 10 characters" type="password" autoComplete="new-password" minLength={10} required /><SubmitButton className="justify-self-start">Change password</SubmitButton></ActionForm>
      </Part>
    </>
  );
}
