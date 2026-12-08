import { test, expect, type Page, type Browser } from "@playwright/test";
import fs from "node:fs";

/* A household replies; the couple and the committee each see it in the bell
   and as New on the guest list. Read status is per person: the couple
   opening it leaves it new for the committee. At phone width throughout. */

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
async function signedIn(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 800 } })).newPage();
  await page.goto("/signin");
  await page.fill("input[name=email]", email);
  await page.click("button[type=submit]");
  await expect(page.getByText(/on its way/i)).toBeVisible();
  await page.goto(latestSignIn(email));
  return page;
}
const noSideScroll = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

test("a household's reply shows in the bell and as New on the guest list, for each person separately", async ({ page, browser }) => {
  // the D'Souzas (Arjun's side) haven't replied yet
  const url = fs.readFileSync("var/e2e-seed.txt", "utf8").split("\n").find((l) => l.startsWith("The D'Souzas:"))!.split(": ")[1].trim();
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  const first = page.getByTestId("event-reply").first();
  await first.getByRole("button", { name: /^attending$/i }).click();
  await expect(first.getByTestId("reply-state")).toHaveText("Saved");

  // the couple: the bell counts it; the list says what changed
  const couple = await signedIn(browser, "couple@example.com");
  await couple.goto("/couple");
  const bell = couple.getByTestId("reply-bell");
  await expect(couple.getByTestId("reply-bell-count")).toBeVisible();
  await bell.click();
  const panel = couple.getByTestId("reply-panel");
  const item = panel.getByRole("button", { name: /The D'Souzas/ });
  await expect(item).toContainText("New");
  await expect(item).toContainText("Attending · 2");
  await expect(item).toContainText("Arjun's side");
  // on a phone the list covers the screen
  const box = await panel.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(370);
  if (shots) await couple.screenshot({ path: `${shots}/bell-panel.png` });

  // tapping it opens the household on Arjun's guest list, and it's no longer new for the couple
  await item.click();
  await expect(couple).toHaveURL(/\/committee\?.*family=groom.*#family-/);
  const card = couple.getByRole("article", { name: "The D'Souzas" });
  await expect(card).toBeVisible();
  await expect(card.getByTestId("reply-tag")).toHaveCount(0);
  await noSideScroll(couple);
  await couple.getByTestId("reply-bell").click();
  await expect(couple.getByTestId("reply-panel").getByRole("button", { name: /The D'Souzas/ })).not.toHaveAttribute("data-unread", "true");

  // the committee hasn't seen it: New on the guest list, with what changed
  const committee = await signedIn(browser, "committee@example.com");
  await committee.goto("/committee?family=groom");
  await committee.getByTestId("changed-filter").click();
  const theirs = committee.getByRole("article", { name: "The D'Souzas" });
  const tag = theirs.getByTestId("reply-tag");
  await expect(tag).toContainText("New");
  await tag.getByText("What changed?").click();
  await expect(tag).toContainText("Attending · 2");
  if (shots) await committee.screenshot({ path: `${shots}/bell-tag.png`, fullPage: true });
  await noSideScroll(committee);
  await tag.getByRole("button", { name: "Mark as seen" }).click();
  await expect(theirs.getByTestId("reply-tag")).toHaveCount(0);
});
