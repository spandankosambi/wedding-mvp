import { test, expect } from "@playwright/test";
import fs from "node:fs";

/* A household replies on the wedding site itself: under each celebration,
   one tap saves; names are ticked; the calendar is offered once saved. */

test.use({ viewport: { width: 375, height: 800 } });

test("guest replies under each celebration on the site; answers stay; the public site renders", async ({ page }) => {
  const out = fs.readFileSync("var/e2e-seed.txt", "utf8");
  // "The Khans" is seed index 7, outside the families that get pre-seeded
  // RSVPs, so this household starts un-responded
  const url = out.split("\n").find((l) => l.startsWith("The Khans:"))!.split(": ")[1].trim();

  // the emailed /rsvp/ link opens the wedding site at the celebrations
  await page.goto(url);
  await expect(page).toHaveURL(/\/w\/[^?]+\?invite=/);
  await page.waitForLoadState("networkidle");
  await expect(page.getByTestId("invite-bar")).toContainText("Khan");
  const replies = page.getByTestId("event-reply");
  const sangeet = page.getByRole("group", { name: "Your reply for Sangeet" });
  await expect(sangeet).toBeVisible();

  // one tap saves; the household's own names are listed, all ticked
  await sangeet.getByRole("button", { name: /^attending$/i }).click();
  await expect(sangeet.getByTestId("reply-state")).toHaveText("Saved");
  await expect(sangeet.getByText("Who's coming · 2 of 2")).toBeVisible();
  await expect(sangeet.getByTestId("event-calendar")).toBeVisible();
  await sangeet.getByLabel("Imran Khan is coming to Sangeet").uncheck({ force: true });
  await expect(sangeet.getByText("Who's coming · 1 of 2")).toBeVisible();
  await expect(sangeet.getByTestId("reply-state")).toHaveText("Saved"); // after a short pause
  const second = replies.nth(1);
  await second.getByRole("button", { name: /can.t make it/i }).click();
  await expect(second.getByTestId("reply-state")).toHaveText("Saved");
  await expect(second.getByTestId("event-calendar")).toHaveCount(0);
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/guest-rsvp.png`, fullPage: true });

  // a note for the family, sent separately
  const note = page.getByTestId("reply-note");
  await note.getByRole("textbox").fill("Arriving late on Friday.");
  await note.getByRole("button", { name: "Send note" }).click();
  await expect(note.getByText("Note sent to the family.")).toBeVisible();

  // coming back: answers, names and note remembered
  await page.goto(url);
  await page.waitForLoadState("networkidle");
  await expect(sangeet.getByRole("button", { name: /attending/i })).toHaveAttribute("aria-pressed", "true");
  await expect(replies.nth(1).getByRole("button", { name: /can.t make it/i })).toHaveAttribute("aria-pressed", "true");
  await expect(sangeet.getByText("Who's coming · 1 of 2")).toBeVisible();
  await expect(page.getByTestId("reply-note").getByRole("textbox")).toHaveValue("Arriving late on Friday.");
  // changing a reply doesn't lose the note
  await replies.nth(1).getByRole("button", { name: /^attending$/i }).click();
  await expect(replies.nth(1).getByTestId("reply-state")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByTestId("reply-note").getByRole("textbox")).toHaveValue("Arriving late on Friday.");

  // nothing spills sideways on a phone
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // the family's shared link has no reply buttons under the celebrations
  await page.goto("/w/ananya-weds-arjun?k=sample");
  await expect(page.getByText(/Ananya/i).first()).toBeVisible();
  await expect(page.getByText(/Reception/i).first()).toBeVisible();
  await expect(page.getByTestId("event-reply")).toHaveCount(0);
});

test("a broken invitation link: a friendly page, nothing about any household", async ({ page }) => {
  await page.goto("/rsvp/not-a-real-token-1234567890");
  await expect(page.getByText("This link has wandered off the guest list.")).toBeVisible();
  await page.goto("/w/ananya-weds-arjun?invite=not-a-real-token-1234567890");
  await expect(page.getByTestId("event-reply")).toHaveCount(0);
  await expect(page.getByTestId("private-invitation")).toBeVisible();
});
