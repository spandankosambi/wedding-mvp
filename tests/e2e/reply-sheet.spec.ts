import { test, expect } from "@playwright/test";
import fs from "node:fs";

/* The reply sheet on a household's invitation: every celebration in one
   place; "We'll attend all" and "Can't make any" in one tap; names for all;
   one calendar file; the note; and the page under it kept in step. Phone width. */

test.use({ viewport: { width: 375, height: 800 } });
const shots = process.env.SHOTS_DIR;

test("attend all, change one, names for all, decline all with a check, and the page follows", async ({ page }) => {
  // "Tau ji & Family": not pre-answered; invited to the Sangeet, Pheras and Reception
  const url = fs.readFileSync("var/e2e-seed.txt", "utf8").split("\n").find((l) => l.startsWith("Tau ji & Family:"))!.split(": ")[1].trim();
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  // the emailed link lands at the celebrations: "Reply to all 3 at once" heads them
  const atTop = page.getByTestId("celebrations-open-sheet");
  await expect(atTop).toHaveText("Reply to all 3 at once");
  await expect(atTop).toBeInViewport();
  // the sheet: every celebration, with when and where
  await atTop.click();
  const sheet = page.getByRole("dialog", { name: "Tau ji & Family" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("sheet-event")).toHaveCount(3);
  await expect(sheet.getByTestId("reply-tally")).toHaveText("3 celebrations to reply to");
  await expect(sheet.getByTestId("sheet-event").first()).toContainText(/\d{1,2}:\d{2} (am|pm)/);
  const box = await sheet.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(370);
  if (shots) await page.screenshot({ path: `${shots}/sheet-open.png` });

  // one tap: attending all three, the whole family
  await sheet.getByRole("button", { name: "We'll attend all" }).click();
  await expect(sheet.getByTestId("sheet-state")).toHaveText("Saved");
  await expect(sheet.getByTestId("reply-tally")).toHaveText("Attending 3");
  await expect(sheet.getByText("Who's coming · 3 of 3")).toBeVisible();
  // one calendar file with all of them
  const cal = sheet.getByRole("link", { name: "Add all 3 to your calendar" });
  await expect(cal).toHaveAttribute("href", /\/rsvp\/[^/]+\/calendar$/);
  const ics = await (await page.request.get(await cal.getAttribute("href") as string)).text();
  expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(3);

  // change one: Reception, can't make it
  const reception = sheet.getByRole("group", { name: "Your reply for Reception" });
  await reception.getByRole("button", { name: "Can't make it" }).click();
  await expect(sheet.getByTestId("reply-tally")).toHaveText("Attending 2 · Can't make it 1");
  await expect(sheet.getByRole("link", { name: "Add both to your calendar" })).toBeVisible();

  // names: Mohit isn't coming, to any of them
  await sheet.locator("label", { hasText: "Mohit Saxena" }).click();
  await expect(sheet.getByLabel("Mohit Saxena is coming")).not.toBeChecked();
  await expect(sheet.getByText("Who's coming · 2 of 3")).toBeVisible();
  await expect(sheet.getByTestId("sheet-state")).toHaveText("Saved");
  await expect(sheet.getByRole("group", { name: "Your reply for Sangeet" })).toContainText("✓ Attending · 2");

  // a note from the sheet
  const note = sheet.getByTestId("reply-note");
  await note.getByRole("textbox").fill("Arriving by the evening flight.");
  await note.getByRole("button", { name: "Send note" }).click();
  await expect(note).toContainText("Note sent to the family.");
  // the heading stays in view, whatever the sheet scrolled to
  await expect(sheet.getByRole("button", { name: "Close your reply" })).toBeInViewport({ ratio: 1 });
  expect(await sheet.evaluate((el) => el.scrollTop)).toBe(0);
  if (shots) await page.screenshot({ path: `${shots}/sheet-answered.png` });

  // can't make any: asks first, since they're attending some
  await sheet.getByRole("button", { name: "Can't make any" }).click();
  await expect(sheet.getByRole("alert")).toContainText("Change all 3 celebrations to Can't make it?");
  await sheet.getByRole("button", { name: "Keep my answers" }).click();
  await expect(sheet.getByTestId("reply-tally")).toHaveText("Attending 2 · Can't make it 1");

  // Done: the page shows the same answers and note, without a reload
  await sheet.getByRole("button", { name: "Done" }).click();
  await expect(sheet).toHaveCount(0);
  const sangeet = page.getByRole("group", { name: "Your reply for Sangeet" });
  await expect(sangeet.getByRole("button", { name: "✓ Attending" })).toBeVisible();
  await expect(sangeet.getByText("Who's coming · 2 of 3")).toBeVisible();
  await expect(page.getByRole("group", { name: "Your reply for Reception" }).getByRole("button", { name: "Can't make it" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("reply-note").getByRole("textbox")).toHaveValue("Arriving by the evening flight.");

  // a change under a celebration shows in the sheet too, opened from the bar
  await page.getByRole("group", { name: "Your reply for Reception" }).getByRole("button", { name: /^attending$/i }).click();
  await expect(page.getByRole("group", { name: "Your reply for Reception" }).getByTestId("reply-state")).toHaveText("Saved");
  await page.evaluate(() => window.scrollTo(0, 0));
  const bar = page.getByTestId("invite-bar-reply");
  await expect(bar).toHaveText("Your replies");
  await expect(bar).toBeInViewport();
  await bar.click();
  await expect(sheet.getByTestId("reply-tally")).toHaveText("Attending 3");

  // can't make any, confirmed
  await sheet.getByRole("button", { name: "Can't make any" }).click();
  await sheet.getByRole("button", { name: "Yes, change all" }).click();
  await expect(sheet.getByTestId("reply-tally")).toHaveText("Can't make it 3");
  await expect(sheet.getByTestId("sheet-calendar")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  // all of it was saved: a fresh visit shows it
  await page.reload();
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("invite-bar-reply")).toHaveText("Your replies");
  await page.getByTestId("rsvp-open-sheet").click();
  await expect(sheet.getByTestId("reply-tally")).toHaveText("Can't make it 3");
  await expect(sheet.getByTestId("reply-note").getByRole("textbox")).toHaveValue("Arriving by the evening flight.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("a shared family link has no reply sheet", async ({ page }) => {
  await page.goto("/w/gaurav-weds-karishma?side=groom&k=sample");
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("invite-bar")).toHaveCount(0);
  await expect(page.getByTestId("celebrations-open-sheet")).toHaveCount(0);
  await expect(page.getByTestId("rsvp-open-sheet")).toHaveCount(0);
});
