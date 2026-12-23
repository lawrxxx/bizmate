import type { Metadata } from "next";
import { changePassword, updateBusiness, updateProfile } from "@/app/actions/account";
import { signOutOthers } from "@/app/actions/passkeys";
import { ActionForm, SubmitButton, TextField } from "@/components/action-form";
import { BusinessFields } from "@/components/business-fields";
import { Approve } from "@/components/passkey/approve";
import { AddPasskey, PasskeyList, RecoveryEmail } from "@/components/passkey/manage";
import { FirstPasskey } from "@/components/passkey/sign-up";
import { Button } from "@/components/ui/button";
import { formatDate, formatTime } from "@/lib/utils";
import { requireBusiness, requireSession } from "@/server/auth";
import { maybe, must, serviceDb, userDb } from "@/server/db";
import { appOrigin, emailOn, passkeysReady } from "@/server/env";
import { isInternalEmail } from "@/server/passkeys/flows";
import { activeKeys } from "@/server/passkeys/keys";
import { liveSessions } from "@/server/passkeys/sessions";

export const metadata: Metadata = { title: "Settings" };
export const maxDuration = 90;
function Part({ id, title, text, children }: { id?: string; title: string; text: string; children: React.ReactNode }) {
  return (
    <section id={id} className="grid gap-5 border-t border-rule py-9 lg:grid-cols-[18rem_1fr]"><div><h2 className="text-2xl">{title}</h2><p className="mt-2 text-pencil">{text}</p></div><div className="sheet p-6">{children}</div></section>
  );
}

export default async function Settings() {
  const { user, business } = await requireBusiness();
  const { sessionId } = await requireSession();
  const [profile, keys, sessions, recovery] = await Promise.all([
    must((await userDb()).from("profiles").select("full_name").eq("id", user.id).single()) as Promise<{ full_name: string }>,
    activeKeys(user.id), liveSessions(user.id),
    maybe(serviceDb().from("recovery_emails").select("email").eq("user_id", user.id).maybeSingle()) as Promise<{ email: string } | null>,
  ]);
  const byEmail = !isInternalEmail(user.email);
  return (
    <>
      <h1 className="mb-7 text-4xl">Settings</h1>
      <Part title="Your business" text="The agents use these details in their work, and so does the AI service behind them, so leave out anything private. Changes apply to new work.">
        <ActionForm action={updateBusiness} className="grid gap-5"><BusinessFields value={business} /><SubmitButton className="justify-self-start">Save business details</SubmitButton></ActionForm>
      </Part>
      <Part title="Your name" text={byEmail ? `Your email is ${user.email}.` : "Only shown on your account."}>
        <ActionForm action={updateProfile} className="grid max-w-sm gap-5"><TextField name="full_name" label="Your name" defaultValue={profile.full_name} autoComplete="name" required /><SubmitButton className="justify-self-start">Save name</SubmitButton></ActionForm>
      </Part>
      {passkeysReady() && (keys.length ? (
        <Part id="passkeys" title="Passkeys" text="These sign you in and approve payments. Keep at least two, on different devices, so losing one doesn't lock you out.">
          <PasskeyList keys={keys.map((k) => ({ id: k.id, name: k.name, synced: k.synced, added: formatDate(k.created_at), used: k.last_used_at ? formatTime(k.last_used_at) : "" }))} />
          <div className="mt-5"><AddPasskey origin={appOrigin()} /></div>
        </Part>
      ) : (
        <Part id="passkeys" title="Set up a passkey" text="Sign in and approve payments the way you unlock your device. Your email and password keep working too.">
          <div className="max-w-md"><FirstPasskey origin={appOrigin()} mode="link" /></div>
        </Part>
      ))}
      {emailOn() && keys.length > 0 && (
        <Part id="recovery" title="If you lose your passkeys" text="We email you a code, you make a new passkey, and it starts working two days later. The wait gives you time to stop anyone else who tries.">
          <RecoveryEmail current={recovery?.email ?? (byEmail ? user.email! : null)} />
        </Part>
      )}
      {emailOn() && byEmail && (
        <Part title="Password" text="Use something you don't use anywhere else.">
          <ActionForm action={changePassword} className="grid max-w-sm gap-5">
            <TextField name="current" label="Current password" type="password" autoComplete="current-password" required />
            <TextField name="password" label="New password" hint="At least 10 characters" type="password" autoComplete="new-password" minLength={10} required />
            <SubmitButton className="justify-self-start">Change password</SubmitButton>
          </ActionForm>
          {keys.length > 0 && (
            <div className="mt-6 border-t border-hair pt-5">
              <Approve ask={{ kind: "password_off" }} by="passkey" trigger={<Button variant="outline">Turn off password sign-in</Button>} title="Turn off password sign-in"
                text={`Only your passkeys will be able to sign in. ${recovery ? "" : `We'll keep ${user.email} as your recovery email.`}`} confirm="Turn it off" />
            </div>
          )}
        </Part>
      )}
      <Part title="Where you're signed in" text="You're signed out after three days without a visit, and after two weeks at most.">
        <ul>
          {sessions.map((s) => (
            <li key={s.id} className="border-b border-hair py-3 first:pt-0 last:border-0"><p className="font-bold">{s.device || "Unknown device"}{s.id === sessionId && <span className="font-normal text-pencil"> (this one)</span>}</p><p className="label">Signed in {formatTime(s.created_at)} with {s.method === "passkey" ? "a passkey" : "email"}, last seen {formatTime(s.last_seen_at)}</p></li>
          ))}
        </ul>
        {sessions.length > 1 && <ActionForm action={signOutOthers} className="mt-4 grid justify-items-start gap-2"><SubmitButton variant="outline">Sign out everywhere else</SubmitButton></ActionForm>}
      </Part>
    </>
  );
}
