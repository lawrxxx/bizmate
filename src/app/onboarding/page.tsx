import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createBusiness } from "@/app/actions/account";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Logo, TestStrip } from "@/components/brand";
import { BusinessFields } from "@/components/business-fields";
import { DraftInput } from "@/components/draft-keeper";
import { SAMPLE_BUSINESS as sample } from "@/lib/sample";
import { getBusiness, requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "Pick a business for the demo" };
export default async function Onboarding() {
  await requireUser();
  if (await getBusiness()) redirect("/app");
  return (
    <>
      <TestStrip />
      <main className="mx-auto max-w-2xl px-5 py-8">
        <Logo />
        <h1 className="mt-8 text-3xl">Pick a business for the demo</h1>
        <p className="mt-2 max-w-prose text-pencil">The agents need someone to work for. Use the made-up restaurant to get going, or describe a business of your own. Only you can see this account.</p>
        <section className="sheet triplicate mt-7 mr-2.5 border-ink/60 p-6 sm:p-8" aria-labelledby="sample-title">
          <div className="flex items-baseline justify-between gap-4"><h2 id="sample-title" className="text-2xl">{sample.name}</h2><span className="label">Sample business</span></div>
          <p className="mt-2">{sample.description}</p>
          <p className="mt-1 text-pencil">{sample.location}</p>
          <ActionForm action={createBusiness} hidden={{ sample: "yes" }} className="mt-5 grid justify-items-start gap-2"><DraftInput /><SubmitButton size="lg" busy="Setting it up…">Use the sample business</SubmitButton></ActionForm>
        </section>
        <details className="mt-10">
          <summary className="link w-fit font-semibold">Describe your own business instead</summary>
          <ActionForm action={createBusiness} className="sheet mt-4 grid gap-5 p-6 sm:p-8">
            <p className="text-pencil">This is a prototype, so please leave out anything private.</p>
            <DraftInput />
            <BusinessFields />
            <SubmitButton className="justify-self-start" busy="Saving…">Save and continue</SubmitButton>
          </ActionForm>
        </details>
      </main>
    </>
  );
}
