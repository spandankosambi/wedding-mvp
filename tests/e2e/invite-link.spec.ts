import { test, expect } from "@playwright/test";
import fs from "node:fs";

/** The seeded family's personal token (the seed prints their /rsvp/ link). */
function tokenOf(family: string) {
  const line = fs.readFileSync("var/e2e-seed.txt", "utf8").split("\n").find((l) => l.startsWith(`${family}:`));
  if (!line) throw new Error(`no seed line for ${family}`);
  return line.split("/rsvp/")[1].trim();
}

test("an invitation opens the wedding site, where the family replies under each celebration", async ({ page }) => {
  const token = tokenOf("The Guptas");
  await page.goto(`/w/ananya-weds-arjun?invite=${token}`);
  await page.waitForLoadState("networkidle");

  // it's the couple's site, greeting the household by name
  await expect(page.getByText(/Ananya/i).first()).toBeVisible();
  const bar = page.getByTestId("invite-bar");
  await expect(bar).toContainText("Dear The Guptas, you're invited");
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/invite-site.png` });

  // the bar opens their reply sheet: the celebrations they're invited to, all in one place
  await bar.getByRole("button", { name: /Reply|Your replies/ }).click();
  const sheet = page.getByRole("dialog", { name: "The Guptas" });
  await expect(sheet.getByTestId("sheet-event")).toHaveCount(3); // invited to 3 of the 5
  await expect(bar).toHaveAttribute("inert", ""); // steps aside while the sheet is open
  await sheet.getByRole("button", { name: "Done" }).click();

  // each celebration on the page has its own reply too
  await page.locator("#celebrations").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("event-reply")).toHaveCount(3);
  await expect(bar).toHaveAttribute("inert", ""); // steps aside while they reply

  // the RSVP section speaks to them and opens the same sheet; no separate page
  const section = page.locator("#rsvp");
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByRole("heading", { name: "Will The Guptas be joining us?" })).toBeVisible();
  await section.getByRole("button", { name: /Reply to all celebrations|See your answers/ }).click();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  if (process.env.SHOTS_DIR) await page.screenshot({ path: `${process.env.SHOTS_DIR}/invite-rsvp-section.png` });

  // the old personal RSVP address (in emails, on cards) opens this same site
  await page.goto(`/rsvp/${token}`);
  await expect(page).toHaveURL(new RegExp(`/w/ananya-weds-arjun\\?invite=${token}#celebrations$`));
});

test("a family that has replied sees their answers", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); // a phone, where most invitations are opened
  await page.goto(`/w/ananya-weds-arjun?invite=${tokenOf("The Iyers")}`);
  await expect(page.getByTestId("invite-bar").getByRole("button", { name: "Your replies" })).toBeVisible();
  if (process.env.SHOTS_DIR) {
    await page.waitForTimeout(2500); // let the opening animation settle
    await page.screenshot({ path: `${process.env.SHOTS_DIR}/invite-phone.png` });
  }
  await expect(page.locator("#rsvp").getByRole("button", { name: /See your answers/ })).toBeAttached();
  await expect(page.locator("[data-testid=event-reply] button[aria-pressed=true]").first()).toBeAttached();
});

test("an old, wrong or other wedding's code opens nothing: only names and the date", async ({ page }) => {
  await page.goto("/w/ananya-weds-arjun?invite=not-a-real-invitation-code-at-all");
  await expect(page.getByTestId("private-invitation")).toContainText(/Ananya/);
  await expect(page.getByTestId("invite-bar")).toHaveCount(0);
  await expect(page.locator("#rsvp")).toHaveCount(0);

  await page.goto(`/w/gaurav-weds-karishma?invite=${tokenOf("The Guptas")}`);
  await expect(page.getByTestId("invite-bar")).toHaveCount(0);
});

test("each household's site shows only their celebrations, and Travel & Stay only when it's theirs", async ({ page }) => {
  const celebration = (name: string) => page.getByRole("heading", { name, level: 3, exact: true });
  const travel = page.getByRole("heading", { name: "Travel & Stay", level: 2 });

  // The Guptas are invited to 3 of the 5 events: just those, and no travel
  await page.goto(`/w/ananya-weds-arjun?invite=${tokenOf("The Guptas")}`);
  await expect(celebration("Sangeet")).toBeAttached();
  await expect(celebration("Pheras")).toBeAttached();
  await expect(celebration("Reception")).toBeAttached();
  await expect(celebration("Haldi")).toHaveCount(0);
  await expect(celebration("Mehendi")).toHaveCount(0);
  await expect(travel).toHaveCount(0);

  // the Sharmas are invited to everything, so Travel & Stay shows on its own
  await page.goto(`/w/ananya-weds-arjun?invite=${tokenOf("Sharma Family")}`);
  await expect(celebration("Haldi")).toBeAttached();
  await expect(travel).toBeAttached();

  // the general site is unchanged
  await page.goto("/w/ananya-weds-arjun?k=sample");
  await expect(celebration("Haldi")).toBeAttached();
  await expect(travel).toBeAttached();
});
