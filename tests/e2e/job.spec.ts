import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { type Page, expect, test } from "@playwright/test";
import JSZip from "jszip";
import { readFileSync } from "node:fs";
import { RESTAURANT } from "../support/restaurant";
import { device } from "./device";

process.loadEnvFile(".env.local");
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
const shots = process.env.SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const shot = async (p: Page, name: string) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const run = Date.now().toString(36);

async function signUp(page: Page, name: string, email: string, start = "/signup") {
  await page.goto(start);
  await page.getByText("Use email and password instead").click();
  const form = page.locator("details");
  await form.getByLabel("Your name").fill(name);
  await form.getByLabel("Email").fill(email);
  await form.getByLabel("Password").fill("a-long-password");
  await form.getByRole("button", { name: "Create account with email" }).click();
  await expect(page.getByRole("heading", { name: "Tell us about your business" })).toBeVisible();
}
/** Customers sign up with a passkey, through a virtual device that really signs. */
async function joinWithPasskey(page: Page, name: string, start = "/signup") {
  const d = await device(page);
  await page.goto(start);
  await page.getByLabel("Your name").first().fill(name);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Tell us about your business" })).toBeVisible();
  return d;
}
/** With PASSKEY_ONLY=1 the app runs without email, so staff use a passkey too. */
const only = Boolean(process.env.PASSKEY_ONLY);
let staffKeys: Awaited<ReturnType<typeof passkeysOn>> = [];
const passkeysOn = async (d: Awaited<ReturnType<typeof device>>) => (await d.cdp.send("WebAuthn.getCredentials", { authenticatorId: d.id })).credentials;
let staffDevice: Awaited<ReturnType<typeof device>> | undefined;
const staffProof = (p: Page) => (only ? undefined : p.getByLabel("Your password").fill("a-long-password"));
async function sign(page: Page, open: string, confirm: string) {
  await page.getByRole("button", { name: open, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: confirm }).click();
}
/** No page may point at another network or show a dollar sign. */
async function everyLinkIsTestnet(page: Page) {
  const links = await page.locator('a[href*="stellar.expert"]').evaluateAll((all) => all.map((a) => (a as HTMLAnchorElement).href));
  expect(links.length).toBeGreaterThan(0);
  for (const l of links) expect(l).toMatch(/^https:\/\/stellar\.expert\/explorer\/testnet\/(tx|contract|account)\//);
  expect(await page.locator("body").innerText()).not.toMatch(/\$\d/);
}
async function describeBusiness(page: Page, name: string, about = "We bake sourdough, rolls and buns by hand every morning.") {
  await page.getByLabel("Business name").fill(name);
  await page.getByLabel("Type of business").fill("Restaurant");
  await page.getByLabel("What do you do?").fill(about);
  await page.getByLabel("Where are you based?").fill(RESTAURANT.location);
  await page.getByLabel("Email for your customers").fill(RESTAURANT.email);
  await page.getByRole("button", { name: "Save and continue" }).click();
}

test.describe.configure({ mode: "serial" });

test("staff approve an outside page-check service", async ({ page }) => {
  const email = `staff-${run}@test.local`;
  if (only) staffDevice = await joinWithPasskey(page, `Sam ${run}`);
  else await signUp(page, "Sam Staff", email);
  await describeBusiness(page, "BizMate HQ");
  await expect(page.getByRole("heading", { name: "What's first on your list?" })).toBeVisible();
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/app$/); // not staff yet
  const { data: users } = await db.auth.admin.listUsers({ perPage: 1000 });
  const { data: named } = await db.from("profiles").select("id").eq("full_name", `Sam ${run}`).maybeSingle();
  await db.from("staff").insert({ user_id: named?.id ?? users.users.find((u) => u.email === email)!.id, role: "admin" });
  await page.goto("/admin/money");
  const listed = page.locator("td").getByText("/api/x402/page-check");
  // Saving again updates the entry, so its payee is always this run's seller.
  const add = page.locator("details").filter({ hasText: "Add a page check service" });
  if ((await add.getAttribute("open")) === null) await add.locator("summary").click();
  await page.getByRole("button", { name: "Add service" }).click();
  await expect(listed).toBeVisible();
  if (staffDevice) staffKeys = await passkeysOn(staffDevice);
  await page.context().storageState({ path: "test-results/staff.json" });
});

test("a customer gets a website, from first idea to final payment", async ({ page, browser }) => {
  page.on("console", (m) => { if (m.type() === "error") console.log(`browser: ${m.text().slice(0, 1500)}`); });
  page.on("pageerror", (e) => console.log(`browser: ${e.stack ?? e.message}`));
  await page.goto("/");
  await shot(page, "01-landing");
  await page.getByLabel("What do you need done?").fill(RESTAURANT.request);
  await page.getByRole("button", { name: "Get a proposal" }).click();
  await shot(page, "02-signup");
  await joinWithPasskey(page, "Ada Alder", page.url());
  await shot(page, "02b-business");
  await describeBusiness(page, RESTAURANT.name, RESTAURANT.description);

  // What they wrote before signing up is still there.
  await expect(page.getByLabel("What do you need done?")).toHaveValue(/opening a restaurant/);
  await page.getByRole("checkbox", { name: /^Website/ }).check();
  await shot(page, "03-request");
  await page.getByRole("button", { name: "Get a proposal" }).click();

  await expect(page.getByRole("heading", { name: "Your proposal is ready" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Website for Fennel Row" })).toBeVisible();
  await shot(page, "04-proposal");
  await page.getByRole("button", { name: "Go ahead for 15.00 test USDC" }).click();

  await expect(page.getByRole("heading", { name: "Pay 15.00 test USDC to start" })).toBeVisible();
  await page.getByRole("button", { name: "Add 20.00 test USDC" }).click();
  await expect(page.getByText("Your balance: 20.00 test USDC")).toBeVisible();
  await shot(page, "05-payment");
  await page.getByRole("button", { name: "Pay 15.00 test USDC" }).click();
  await expect(page.getByRole("dialog")).toContainText("Website for Fennel Row");
  await shot(page, "05b-approve");
  await page.getByRole("button", { name: "Approve 15.00 test USDC" }).click();
  await expect(page.getByRole("heading", { name: "The work" })).toBeVisible();
  await expect(page.getByText("Working on it").first()).toBeVisible();
  await shot(page, "06-working");

  await expect(page.getByRole("heading", { name: "Take a look and tell us" })).toBeVisible({ timeout: 100_000 });
  const jobId = page.url().split("/").pop()!;

  // Everyone on the team really did their part.
  const { data: tasks } = await db.from("tasks").select("agent,status,output,kind").eq("job_id", jobId).order("position");
  expect(tasks!.every((t) => t.status === "done")).toBe(true);
  expect(tasks!.filter((t) => t.kind === "work").map((t) => t.agent)).toEqual(["research_analyst", "content_strategist", "graphic_designer", "web_developer"]);
  expect(tasks!.find((t) => t.agent === "web_developer")!.output.checks.rounds).toBeGreaterThan(0);

  // The agent's purchase passed the rules and was paid over x402, out of the escrow.
  const { data: spend } = await db.from("spend_requests").select("*").eq("job_id", jobId);
  expect(spend).toHaveLength(1);
  expect(spend![0]).toMatchObject({ status: "paid", amount: 500_000, decided_by: "cfo", agent: "web_developer" });
  expect(spend![0].checks.every((c: { passed: boolean }) => c.passed)).toBe(true);
  await expect(page.getByText("x402 service paid")).toBeVisible();
  // The customer sees the decision, and what the contract itself holds.
  await expect(page.getByRole("heading", { name: "Agent spending" })).toBeVisible();
  await expect(page.getByText("11 of 11 rules passed")).toBeVisible();
  await expect(page.getByText("Work delivered", { exact: true })).toBeVisible();
  await expect(page.getByText("14.95 test USDC", { exact: true })).toBeVisible();
  await everyLinkIsTestnet(page);

  // The website opens, sealed off from the app.
  const site = page.frameLocator('iframe[title="Preview of your website"]');
  await expect(site.getByRole("heading", { level: 1 })).toHaveText("Dinner, a short walk away");
  await expect.poll(() => site.locator(".hero img").evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => site.locator("h1").evaluate(() => document.fonts.check('700 20px "Bitter"'))).toBe(true);
  await page.waitForTimeout(800);
  await shot(page, "07-review");

  // The words can be read, but the full downloads wait until the work is accepted.
  await expect(page.getByText("Full download unlocks when you accept the work")).toBeVisible();
  await expect(page.getByRole("link", { name: /Download everything/ })).toHaveCount(0);
  const { data: made } = await db.from("deliverables").select("id,kind").eq("job_id", jobId);
  const open = async (kind: string) => (await page.request.get(`/api/files/${made!.find((d) => d.kind === kind)!.id}`, { maxRedirects: 0 })).status();
  expect([await open("archive"), await open("website"), await open("document"), await open("image")]).toEqual([403, 403, 302, 302]);

  // One round of changes.
  await page.getByRole("button", { name: "Ask for changes" }).click();
  await shot(page, "08-changes");
  await page.getByLabel("What should be different?").fill("Please make the headline say your table is nearly ready.");
  await page.getByRole("button", { name: "Send changes" }).click();
  await expect(page.getByText("Your changes are done and ready to review.")).toBeVisible({ timeout: 60_000 });
  await expect(page.frameLocator('iframe[title="Preview of your website"]').getByRole("heading", { level: 1 })).toHaveText("Your table is nearly ready");

  // Nobody else can see any of it.
  const other = await (await browser.newContext()).newPage();
  if (only) await joinWithPasskey(other, "Nosy");
  else await signUp(other, "Nosy", `nosy-${run}@test.local`);
  await describeBusiness(other, "Nosy Ltd");
  await expect(other.getByRole("heading", { name: "What's first on your list?" })).toBeVisible();
  await shot(other, "09-empty");
  await other.goto(`/app/jobs/${jobId}`);
  await expect(other.getByRole("heading", { name: "We can't find that page" })).toBeVisible();
  const { data: file } = await db.from("deliverables").select("id").eq("job_id", jobId).limit(1).single();
  expect((await other.request.get(`/api/files/${file!.id}`)).status()).toBe(404);

  await sign(page, "Accept the work", "Accept and release");
  await expect(page.getByText("You accepted the work. This job is complete.")).toBeVisible();
  await expect(page.getByText("Work accepted, payment released")).toBeVisible();
  await expect(page.getByText("Settled", { exact: true })).toBeVisible();
  // Files download and hold what they should.
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Download everything/ }).click()]);
  const all = await JSZip.loadAsync(readFileSync(await download.path()));
  const names = Object.keys(all.files);
  for (const want of [/research\.docx$/, /website-copy\.docx$/, /logo\.svg$/, /social-banner\.png$/, /website\.zip$/]) expect(names.some((n) => want.test(n)), String(want)).toBe(true);
  const web = await JSZip.loadAsync(await all.file(names.find((n) => n.endsWith("website.zip"))!)!.async("nodebuffer"));
  expect(Object.keys(web.files)).toEqual(expect.arrayContaining(["index.html", "styles.css", "logo.svg", "illustration.svg", "fonts.css", "READ ME FIRST.txt"]));

  const { data: ledger } = await db.from("ledger_entries").select("account,amount").eq("job_id", jobId);
  const total = (a: string) => ledger!.filter((l) => l.account === a).reduce((n, l) => n + l.amount, 0);
  expect({ customer: total("customer"), escrow: total("escrow"), agent: total("agent_spending"), vendor: total("vendor"), treasury: total("treasury") })
    .toEqual({ customer: -150_000_000, escrow: 0, agent: 0, vendor: 500_000, treasury: 149_500_000 });
  await shot(page, "10-complete");
  await page.goto("/app"); await shot(page, "11-dashboard");
  await page.goto("/app/payments"); await expect(page.getByText("5.00 test USDC", { exact: true })).toBeVisible(); await everyLinkIsTestnet(page); await shot(page, "12-payments");
  await page.goto("/app/settings"); await shot(page, "13-settings");

  const staff = await (await browser.newContext({ storageState: "test-results/staff.json" })).newPage();
  await staff.goto("/admin"); await shot(staff, "14-admin");
  await staff.goto(`/admin/jobs/${jobId}`); await shot(staff, "15-admin-job");
  await staff.goto("/admin/money"); await shot(staff, "16-admin-money");
});

test("a problem is reported and staff split the money", async ({ page, browser }) => {
  await joinWithPasskey(page, "Dee");
  await describeBusiness(page, "Dee's Buns");
  await expect(page.getByRole("heading", { name: "What's first on your list?" })).toBeVisible();
  await page.goto("/app/new");
  await page.getByLabel("What do you need done?").fill("Please research bakeries around us and what people look for.");
  await page.getByRole("checkbox", { name: /^Market research/ }).check();
  await page.getByRole("button", { name: "Get a proposal" }).click();
  await page.getByRole("button", { name: "Go ahead for 3.00 test USDC" }).click();
  await page.getByRole("button", { name: "Add 20.00 test USDC" }).click();
  await sign(page, "Pay 3.00 test USDC", "Approve 3.00 test USDC");
  await expect(page.getByRole("heading", { name: "Take a look and tell us" })).toBeVisible();
  await page.getByRole("button", { name: "Report a problem" }).click();
  await page.getByLabel("What went wrong?").fill("The report misses the two bakeries on our street.");
  await page.getByRole("button", { name: "Stop and report" }).click();
  await expect(page.getByText("the test USDC stays in escrow until it is decided")).toBeVisible();
  await shot(page, "17-disputed");

  const staff = await (await browser.newContext({ storageState: "test-results/staff.json" })).newPage();
  if (staffDevice) {
    // The first page is gone, so its device is too. Carry the passkey over.
    const mine = await device(staff);
    for (const credential of staffKeys) await mine.cdp.send("WebAuthn.addCredential", { authenticatorId: mine.id, credential });
  }
  await staff.goto(`/admin/jobs/${page.url().split("/").pop()}`);
  await staff.getByRole("button", { name: "Decide", exact: true }).click();
  await staff.getByLabel(/Give back to the customer/).fill("99");
  await staff.getByLabel("Reason").fill("The report is thinner than we promised, so you get half back.");
  await staffProof(staff);
  await staff.getByRole("button", { name: "Decide and pay out" }).click();
  await expect(staff.getByText("The refund can't be more than what is held.")).toBeVisible();
  await staff.getByLabel(/Give back to the customer/).fill("1.5");
  await staffProof(staff);
  await staff.getByRole("button", { name: "Decide and pay out" }).click();
  await expect(staff.getByText("Complete", { exact: true })).toBeVisible();
  await expect(page.getByText("You get back 1.50 test USDC.")).toBeVisible();
  await page.goto("/app/payments");
  await expect(page.getByText("18.50 test USDC")).toBeVisible();
});
