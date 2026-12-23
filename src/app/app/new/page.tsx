import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { submitRequest } from "@/app/actions/jobs";
import { ActionForm, AreaField, SubmitButton } from "@/components/action-form";
import { DraftClear } from "@/components/draft-keeper";
import { formatMoney } from "@/lib/money";
import { isSampleJob } from "@/lib/sample";
import { SERVICES, SERVICE_IDS, expandServices } from "@/lib/services";
import { requireBusiness } from "@/server/auth";
import { canTakeWork } from "@/server/env";

export const metadata: Metadata = { title: "New job" };
export default async function NewJob({ searchParams }: { searchParams: Promise<{ request?: string }> }) {
  await requireBusiness();
  const { request } = await searchParams;
  const sample = isSampleJob({ request: request ?? "" });
  const total = (s: (typeof SERVICE_IDS)[number]) => expandServices([s]).reduce((n, x) => n + SERVICES[x].price, 0n);
  return (
    <div className="mx-auto max-w-2xl">
      <DraftClear />
      <h1 className="text-4xl">New job</h1>
      {sample && <p className="mt-3 text-pencil">This is the sample job. Send it as it is, or change anything you like.</p>}
      {!canTakeWork() && <p className="sheet sheet-pink mt-5 p-4 font-semibold">Proposals are unavailable right now because this copy of the prototype isn&apos;t fully set up. You can send your request, and it will wait here until it is.</p>}
      <ActionForm action={submitRequest} hidden={{ id: randomUUID() }} className="sheet mt-6 grid gap-7 p-6 sm:p-8">
        <AreaField name="request" label="What do you need done?" hint="Write it the way you'd say it. Mention anything that must be included." defaultValue={request?.slice(0, 1500)} className="min-h-44 text-lg" required minLength={20} maxLength={6000} />
        <fieldset>
          <legend className="font-semibold">What kind of work is it?<span className="font-normal text-pencil"> (optional)</span></legend>
          <p className="mt-0.5 text-sm text-pencil">Not sure? Leave this empty and the coordinator agent picks what fits.</p>
          <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
            {SERVICE_IDS.map((s) => (
              <label key={s} className="flex gap-3 rounded-sheet border border-rule p-3.5 hover:border-ink has-checked:border-pen has-checked:bg-pen-wash">
                <input type="checkbox" name="services" value={s} defaultChecked={sample && s === "website"} className="mt-1 size-4.5 shrink-0 accent-pen" />
                <span><span className="font-semibold">{SERVICES[s].label}</span> <span className="num text-pencil">{formatMoney(total(s))}</span><span className="block text-sm text-pencil">{SERVICES[s].short}</span></span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-1.5">
          <label htmlFor="files" className="font-semibold">Anything we should see?<span className="font-normal text-pencil"> (optional)</span></label>
          <p className="text-sm text-pencil">Up to 3 files, 1.3 MB each. PNG, JPG, WebP or PDF. They&apos;re stored with the job. The agents don&apos;t read them yet.</p>
          <input id="files" name="files" type="file" multiple accept="image/png,image/jpeg,image/webp,application/pdf"
            className="mt-1 rounded-sheet border border-dashed border-ink/45 p-3 text-sm file:mr-4 file:min-h-9 file:rounded-sheet file:border file:border-solid file:border-ink/70 file:bg-paper file:px-3 file:font-semibold" />
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2"><SubmitButton size="lg" busy="Sending…">Get a proposal</SubmitButton><p className="text-pencil">Nothing to pay yet. Prices are in test USDC.</p></div>
      </ActionForm>
    </div>
  );
}
