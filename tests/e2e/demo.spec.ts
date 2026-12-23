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

test("the contract on public testnet refuses to break its own rules", async ({ page }) => {
  await page.goto("/demo");
  const box = page.locator("#limits");
  for (const [ask, says] of [
    ["Buy a page check for 0.05", "Allowed"], ["Pay an earlier purchase again", "PaymentExists"], ["Send 0.05 to an unknown address", "PayeeNotAllowed"],
    ["Spend 5.00 in one go", "OverPaymentLimit"], ["Spend another 0.50", "OverSpendLimit"], ["Pay ourselves before the work is done", "WrongStatus"],
  ] as const) {
    await box.getByRole("button", { name: ask }).click();
    await expect(box.getByRole("status")).toContainText(says, { timeout: 15_000 });
    await expect(box.getByRole("status")).toContainText("Nothing was sent");
  }
});
