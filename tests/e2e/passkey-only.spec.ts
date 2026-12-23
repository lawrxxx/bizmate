import { mkdirSync } from "node:fs";
import { type Page, expect, test } from "@playwright/test";
import { device, sync } from "./device";

// How the app ships: no EMAIL_SIGN_IN, so passkeys are the only way in.
// Run with PASSKEY_ONLY=1 against an app started without that setting.
test.skip(!process.env.PASSKEY_ONLY, "needs an app started with email off");
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

test("everything works with a passkey, and nothing asks for an email", async ({ page, browser }) => {
  for (const path of ["/login", "/signup", "/recover"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.locator("input[type=email], input[type=password]")).toHaveCount(0);
    await expect(page.getByText(/email/i)).toHaveCount(0);
    await shot(page, `only-${path.slice(1)}`);
  }
  for (const path of ["/forgot", "/reset?ticket=x", "/auth/confirm?code=x"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }

  const d = await device(page);
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Noor");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.getByText("Describe your own business instead").click();
  await page.getByLabel("Business name").fill("Noor Ltd");
  await page.getByLabel("Type of business").fill("Bakery");
  await page.getByLabel("What do you do?").fill("We bake sourdough, rolls and buns by hand every morning.");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page.getByText("You have one passkey. If you lose it")).toBeVisible();

  await page.getByRole("link", { name: "Add a passkey" }).click();
  await expect(page.getByRole("heading", { name: "Passkeys", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "If you lose your passkeys" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Password" })).toHaveCount(0);
  await shot(page, "only-settings");
  await d.cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "usb", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  await page.getByRole("button", { name: "Add another passkey" }).click();
  await page.getByRole("button", { name: "Approve the new passkey" }).click();
  await expect(page.getByText("Passkey added. You can sign in with it now.")).toBeVisible();

  await page.goto("/app/payments");
  await page.getByRole("button", { name: /^Add 20/ }).click();
  await expect(page.getByText("20.00 test USDC").first()).toBeVisible();

  const other = await (await browser.newContext()).newPage();
  await sync(d, await device(other));
  await other.goto("/login");
  await other.getByRole("button", { name: "Sign in with a passkey" }).click();
  await expect(other).toHaveURL(/\/app$/);
});
