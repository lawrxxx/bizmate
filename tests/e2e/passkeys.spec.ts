import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { type Page, expect, test } from "@playwright/test";
import { device, sync } from "./device";

process.loadEnvFile(".env.local");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const run = Date.now().toString(36);
const home = (page: Page) => expect(page.getByRole("heading", { name: "What's first on your list?" })).toBeVisible();

// These cover email and recovery too, so they need EMAIL_SIGN_IN=on.
test.skip(Boolean(process.env.PASSKEY_ONLY), "needs an app started with email on");

async function join(page: Page, name: string) {
  const d = await device(page);
  await page.goto("/signup");
  await page.getByLabel("Your name").first().fill(name);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.getByText("Describe your own business instead").click();
  await page.getByLabel("Business name").fill(`${name} Ltd`);
  await page.getByLabel("Type of business").fill("Bakery");
  await page.getByLabel("What do you do?").fill("We bake sourdough, rolls and buns by hand every morning.");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await home(page);
  return d;
}
async function code(to: string) {
  for (let i = 0; i < 40; i++) {
    const { messages } = (await (await fetch(`http://localhost:8025/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()) as { messages: { ID: string }[] };
    if (messages[0]) {
      const m = (await (await fetch(`http://localhost:8025/api/v1/message/${messages[0].ID}`)).json()) as { HTML: string };
      return /\b(\d{6})\b/.exec(m.HTML.replace(/<[^>]+>/g, " "))![1]!;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("no mail");
}

test("sign up, sign out, sign back in, and from a second browser", async ({ page, browser }) => {
  await page.goto("/signup"); await shot(page, "p1-signup");
  const d = await join(page, "Ida");
  // Nothing on the page can read the session.
  expect(await page.evaluate(() => document.cookie)).toBe("");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
  await shot(page, "p2-login");
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await home(page);

  const other = await (await browser.newContext()).newPage(), copy = await device(other);
  await sync(d, copy);
  await other.goto("/login");
  await other.getByRole("button", { name: "Sign in with a passkey" }).click();
  await home(other);

  await page.goto("/app/settings");
  await page.getByRole("button", { name: "Sign out everywhere else" }).click();
  await expect(page.getByText("(this one)")).toBeVisible();
  await expect(page.getByText(/^Signed in .* with a passkey/)).toHaveCount(1);
  await other.goto("/app");
  await expect(other.getByText("You've been signed out to keep your account safe")).toBeVisible();
});

test("a cancelled or unknown passkey says so and signs nobody in", async ({ page }) => {
  const d = await device(page);
  await page.goto("/login");
  await d.cdp.send("WebAuthn.setUserVerified", { authenticatorId: d.id, isUserVerified: false });
  await page.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(page.getByText("That was cancelled or took too long")).toBeVisible({ timeout: 100_000 });
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
});

test("browsers without passkeys are told, and email still works", async ({ browser }) => {
  const old = await (await browser.newContext()).newPage();
  await old.addInitScript(() => { Reflect.deleteProperty(window, "PublicKeyCredential"); });
  await old.goto("/login");
  await expect(old.getByText("This browser can't use passkeys")).toBeVisible();
  await expect(old.getByRole("button", { name: "Sign in with a passkey" })).toBeHidden();
  await shot(old, "p3-unsupported");
  await old.goto("/signup");
  await old.getByText("Use email and password instead").click();
  const form = old.locator("details");
  await form.getByLabel("Your name").fill("Olga");
  await form.getByLabel("Email").fill(`olga-${run}@test.local`);
  await form.getByLabel("Password").fill("a-long-password");
  await form.getByRole("button", { name: "Create account with email" }).click();
  await expect(old.getByRole("heading", { name: "Pick a business for the demo" })).toBeVisible();

  const inApp = await (await browser.newContext({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Instagram 300.0" })).newPage();
  await inApp.goto("/login");
  await expect(inApp.getByText("Open this page in Safari or Chrome")).toBeVisible();
});

test("add a second passkey, set a recovery email, lose everything, get back in", async ({ page, browser }) => {
  const d = await join(page, "Rae"), email = `rae-${run}@test.local`;
  await expect(page.getByText("You have one passkey and no recovery email")).toBeVisible();
  await page.goto("/app/settings");
  await page.getByLabel("Recovery email").fill(email);
  await page.getByRole("button", { name: "Send a code" }).click();
  await page.getByLabel("Code from the email").fill(await code(email));
  await page.getByRole("button", { name: "Confirm code" }).click();
  await expect(page.getByText(`We'll use ${email}`)).toBeVisible();
  await fetch("http://localhost:8025/api/v1/messages", { method: "DELETE" });

  // A second device: the first one won't make a duplicate, so plug in another.
  await d.cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.getByRole("button", { name: "Add another passkey" }).click();
  await page.getByRole("button", { name: "Approve the new passkey" }).click();
  await expect(page.getByText("Passkey added. You can sign in with it now.")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(2);
  await shot(page, "p4-settings");
  await page.getByRole("button", { name: /^Remove / }).last().click();
  await page.getByRole("button", { name: "Remove this passkey" }).click();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);

  const fresh = await (await browser.newContext()).newPage();
  await device(fresh);
  await fresh.goto("/login");
  await fresh.getByRole("link", { name: "Lost your passkey?" }).click();
  await fresh.getByLabel("Your recovery email").fill(email);
  await shot(fresh, "p5-recover");
  await fresh.getByRole("button", { name: "Send me a code" }).click();
  await fresh.getByLabel("Code from the email").fill(await code(email));
  await fresh.getByRole("button", { name: "Continue" }).click();
  await fresh.getByRole("button", { name: "Make a new passkey" }).click();
  await expect(fresh.getByText("Your new passkey is saved")).toBeVisible();
  await shot(fresh, "p6-wait");
  await page.goto("/app");
  await expect(page.getByText("Someone is trying to recover this account")).toBeVisible();
  await shot(page, "p7-warning");

  // Too early, then on time.
  await fresh.goto("/login");
  await fresh.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(fresh.getByText("You'll be able to sign in with this passkey from")).toBeVisible();
  const { data } = await db.from("recoveries").select("ready_at").eq("status", "waiting").order("created_at", { ascending: false }).limit(1).single();
  await fresh.waitForTimeout(Math.max(0, Date.parse(data!.ready_at) - Date.now()) + 1000);
  await fresh.getByRole("button", { name: "Sign in with a passkey" }).click();
  await home(fresh);
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login/);
});
