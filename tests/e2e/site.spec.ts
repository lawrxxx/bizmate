import { expect, test } from "@playwright/test";

// These need nothing set up behind the app, so they also run against a fresh clone.
test("the public pages describe one product, and there is no separate demo", async ({ page, request }) => {
  for (const path of ["/", "/signup", "/login"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const text = await page.locator("body").innerText();
    expect(text).not.toMatch(/\bdemo\b|\bsample\b|made-up/i);
    expect(text).toMatch(/Stellar/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect((await request.get("/demo")).status()).toBe(404);
});

test("asking for work starts with a real account", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("What do you need done?").fill("We need a website with our story and how to find us.");
  await page.getByRole("button", { name: "Get a proposal" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  // Either sign-up works, or the page says that it doesn't. Never something in between.
  await expect(page.getByLabel("Your name").first().or(page.getByText("Accounts aren't available right now"))).toBeVisible();
});

test("the app's own pages send visitors to sign in", async ({ page }) => {
  for (const path of ["/app", "/app/new", "/app/payments", "/app/settings", "/onboarding", "/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
  }
});
