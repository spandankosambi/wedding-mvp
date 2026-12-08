import { test, expect, type Browser, type BrowserContextOptions } from "@playwright/test";
import fs from "node:fs";

/* Filling a guest from the phone's contacts. Android's contact picker is
   stood in for here (browsers in tests have none); an iPhone gets Safari's
   AutoFill hint instead; a laptop sees neither. At phone width. */

const shots = process.env.SHOTS_DIR;
const PHONE = { viewport: { width: 375, height: 800 } };
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function latestSignIn(email: string): string {
  const lines = fs.readFileSync("var/outbox/mail.jsonl", "utf8").trim().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = JSON.parse(lines[i]);
    if (m.to === email && m.signInUrl) return m.signInUrl;
  }
  throw new Error("no sign-in email");
}
async function familyForm(browser: Browser, opts: BrowserContextOptions, picked?: unknown) {
  const ctx = await browser.newContext(opts);
  if (picked !== undefined) {
    await ctx.addInitScript((contact) => {
      // what Chrome on Android offers: one contact, chosen by the person
      (window as unknown as Record<string, unknown>).ContactsManager = function ContactsManager() {};
      Object.defineProperty(navigator, "contacts", {
        value: {
          getProperties: async () => ["name", "tel", "email"],
          select: async () => (contact ? [contact] : []),
        },
      });
    }, picked);
  }
  const page = await ctx.newPage();
  await page.goto("/signin");
  await page.fill("input[name=email]", "committee@example.com");
  await page.click("button[type=submit]");
  await expect(page.getByText(/on its way/i)).toBeVisible();
  await page.goto(latestSignIn("committee@example.com"));
  await page.goto("/committee?family=bride");
  await page.getByRole("button", { name: "Add family" }).click();
  return page;
}

test("Android: Contacts fills the guest's name and number, and they're saved", async ({ browser }) => {
  const page = await familyForm(browser, PHONE, { name: ["Ramesh Kaka"], tel: ["022 2345 6789", "+91 98765 01234"], email: [] });
  const dialog = page.getByRole("dialog");
  await dialog.getByPlaceholder("Sharma Family").fill("Ramesh Kaka's family");
  await dialog.getByRole("button", { name: /Pick guest 1 from your phone's contacts/ }).click();
  await expect(dialog.getByLabel("Guest 1 name")).toHaveValue("Ramesh Kaka");
  await expect(dialog.getByLabel("Guest 1 phone")).toHaveValue("+91 98765 01234");
  if (shots) await dialog.screenshot({ path: `${shots}/contact-pick.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: "Save family" }).click();
  await expect(dialog).toHaveCount(0);
  const card = page.getByRole("article", { name: "Ramesh Kaka's family" });
  await expect(card).toContainText("+91 98765 01234");
});

test("Android: a name already typed stays; a contact with no number says so", async ({ browser }) => {
  const page = await familyForm(browser, PHONE, { name: ["Someone Else"], tel: [], email: [] });
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Guest 1 name").fill("Meena Ben");
  await dialog.getByRole("button", { name: /Pick Meena Ben from your phone's contacts/ }).click();
  await expect(dialog.getByRole("alert")).toContainText("That contact has no phone number saved");
  await expect(dialog.getByLabel("Guest 1 name")).toHaveValue("Meena Ben");
  await expect(dialog.getByLabel("Guest 1 phone")).toHaveValue("");
});

test("Android: closing the contact list changes nothing", async ({ browser }) => {
  const page = await familyForm(browser, PHONE, null);
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /from your phone's contacts/ }).click();
  await expect(dialog.getByLabel("Guest 1 phone")).toHaveValue("");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
});

test("iPhone: no Contacts button, a hint for Safari's AutoFill, and boxes labelled for it", async ({ browser }) => {
  const page = await familyForm(browser, { ...PHONE, userAgent: IPHONE_UA, isMobile: true, hasTouch: true });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("autofill-hint")).toContainText("AutoFill Contact");
  await expect(dialog.getByRole("button", { name: /from your phone's contacts/ })).toHaveCount(0);
  await expect(dialog.getByLabel("Guest 1 name")).toHaveAttribute("autocomplete", "section-guest0 name");
  await expect(dialog.getByLabel("Guest 1 phone")).toHaveAttribute("autocomplete", "section-guest0 tel");
  await expect(dialog.getByLabel("Guest 1 email")).toHaveAttribute("autocomplete", "section-guest0 email");
  if (shots) await dialog.screenshot({ path: `${shots}/contact-iphone.png` });
});

test("laptop: neither the button nor the hint", async ({ browser }) => {
  const page = await familyForm(browser, { viewport: { width: 1280, height: 800 } });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Guest 1 phone")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /from your phone's contacts/ })).toHaveCount(0);
  await expect(dialog.getByTestId("autofill-hint")).toHaveCount(0);
});
