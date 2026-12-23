import { expect, test } from "@playwright/test";

// Needs no sign-in, no database and no keys, so it also covers a bare deployment.
test("anyone can see how the demo works and what is real", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Prototype on Stellar testnet.")).toBeVisible();
  await page.getByRole("link", { name: "How the demo works" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "How the demo works" })).toBeVisible();
  await expect(page.locator("#run li")).not.toHaveCount(0);
  const links = await page.locator('a[href*="stellar.expert"]').evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
  expect(links.length).toBeGreaterThan(8);
  for (const l of links) expect(l).toContain("/explorer/testnet/");
  for (const path of ["/", "/demo", "/signup", "/login"]) {
    await page.goto(path);
    expect(await page.locator("body").innerText(), path).not.toMatch(/\$\d/);
  }
});

test("the app's own pages send visitors to sign in", async ({ page }) => {
  for (const path of ["/app", "/app/payments", "/onboarding", "/admin"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole("heading", { level: 1, name: "Sign in" })).toBeVisible();
  }
});
