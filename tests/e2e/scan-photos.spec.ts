import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";

/* The scan screen on a phone: photos, a document, pasted text and remarks.
   Locally there's no AI key, so photo reading shows as "not switched on"
   and pasted text goes through the built-in reader. (The photo path itself
   is tested in tests/unit/import/scan-photos.test.ts.) */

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

test.use({ viewport: { width: 375, height: 800 } });

test("scan: no developer wording, remarks box, pasted list reads into households", async ({ page }) => {
  await signIn(page, "couple@example.com");
  await page.goto("/committee/import?family=groom&mode=scan");
  await page.waitForLoadState("networkidle");
  await expect(page.getByRole("heading", { name: /Photos of the list/ })).toBeVisible();
  await expect(page.getByText("Reading photos isn't switched on yet.")).toBeVisible();
  await expect(page.locator("main")).not.toContainText("AI_API_KEY");
  await expect(page.getByTestId("scan-remarks")).toBeVisible();
  // nothing spills sideways on a phone
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  if (shots) await page.screenshot({ path: `${shots}/scan-step.png`, fullPage: true });

  // a photo in the document picker is turned away with a pointer to the right place
  await page.getByTestId("scan-file-input").setInputFiles({ name: "list.jpg", mimeType: "image/jpeg", buffer: Buffer.from([0xff, 0xd8, 0xff, 0xd9]) });
  await expect(page.getByText(/Photos go in/)).toBeVisible();

  await page.getByTestId("scan-text").fill("Sharma family - 4\nRajesh Mehta, Kavita Mehta");
  await page.getByTestId("scan-remarks").fill("All groom side.");
  await page.getByRole("button", { name: "Read the list" }).click();
  await expect(page.getByText("Sharma family").first()).toBeVisible({ timeout: 30_000 });
});
