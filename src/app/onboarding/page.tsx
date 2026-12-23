import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createBusiness } from "@/app/actions/account";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Logo } from "@/components/brand";
import { BusinessFields } from "@/components/business-fields";
import { DraftInput } from "@/components/draft-keeper";
import { getBusiness, requireUser } from "@/server/auth";

export const metadata: Metadata = { title: "About your business" };
export default async function Onboarding() {
  await requireUser();
  if (await getBusiness()) redirect("/app");
  return (
    <>
      <main className="mx-auto max-w-2xl px-5 py-8">
        <Logo />
        <div className="sheet triplicate mt-8 mr-2.5 border-ink/60 p-6 sm:p-9">
          <h1 className="text-3xl">Tell us about your business</h1>
          <p className="mt-2 text-pencil">You only fill this in once, and you can change it any time in settings. The agents and the AI service behind them see it, so leave out anything private.</p>
          <ActionForm action={createBusiness} className="mt-7 grid gap-5">
            <DraftInput />
            <BusinessFields />
            <SubmitButton className="justify-self-start" busy="Saving…">Save and continue</SubmitButton>
          </ActionForm>
        </div>
      </main>
    </>
  );
}
