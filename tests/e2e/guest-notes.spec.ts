import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";

/* A household's note reaches the couple: a count on the Overview and on the
   guest list, both leading to the Notes tab, newest first. */

test.use({ viewport: { width: 375, height: 800 } });
const shots = process.env.SHOTS_DIR;

function latestSignIn(email: string): string {
  const lines = fs.readFileSync("var/outbox/mail.jsonl", "utf8").trim().split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = JSON.parse(lines[i]);
    if (m.to === email && m.signInUrl) return m.signInUrl;
  }
  throw new Error("no sign-in email");
}
async function signIn(page: Page, email: string) {
  await page.goto("/signin");
  await page.fill("input[name=email]", email);
  await page.click("button[type=submit]");
  await expect(page.getByText(/on its way/i)).toBeVisible();
  await page.goto(latestSignIn(email));
}

test("a guest's note shows on the Overview and the guest list, newest first", async ({ page, browser }) => {
  const text = `Two more cousins coming from Surat (${Date.now().toString(36)})`;
  const url = fs.readFileSync("var/e2e-seed.txt", "utf8").split("\n").find((l) => l.startsWith("The Iyers:"))!.split(": ")[1].trim();

  // the household writes a note on their invitation
  const guest = await (await browser.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  await guest.goto(url);
  await guest.waitForLoadState("networkidle");
  const box = guest.getByTestId("reply-note");
  await box.getByRole("textbox").fill(text);
  await box.getByRole("button", { name: "Send note" }).click();
  await expect(box.getByText("Note sent to the family.")).toBeVisible();

  // the couple's Overview shows a count per side; one of them leads to it
  await signIn(page, "couple@example.com");
  await page.goto("/couple");
  const panel = page.getByTestId("overview-notes");
  await expect(panel).toBeVisible();
  if (shots) { await panel.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/notes-overview.png` }); }
  let found = false;
  for (const href of await panel.getByRole("link").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!))) {
    await page.goto(href);
    const first = page.getByTestId("guest-notes").locator("li").first();
    if (await first.count() && (await first.innerText()).includes(text)) { found = true; break; }
  }
  expect(found).toBe(true);

  // newest first: the Iyers are at the top, with their answers and a way to call
  const top = page.getByTestId("guest-notes").locator("li").first();
  await expect(top).toContainText("The Iyers");
  await expect(top.getByRole("blockquote")).toContainText(text);
  await expect(page.getByRole("link", { name: /^Notes · \d+$/ })).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  if (shots) await page.screenshot({ path: `${shots}/notes-tab.png`, fullPage: true });

  // on the Families tab, the count near the top leads back here
  await page.getByRole("link", { name: /^Families · / }).click();
  await page.getByTestId("notes-count").click();
  await expect(page).toHaveURL(/view=notes/);
  await expect(page.getByTestId("guest-notes")).toContainText(text);
});
