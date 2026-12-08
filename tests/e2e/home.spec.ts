import { test, expect } from "@playwright/test";

/* The home page: Sign in reachable on a phone, the hero's words, and the
   guest demo working the way replies work today. */

const shots = process.env.SHOTS_DIR;

test("phone: Sign in and Create site side by side at the top, nothing off the edge", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 }); // a small Android
  await page.goto("/");
  const bar = page.locator("header.nav");
  const signIn = bar.getByRole("link", { name: "Sign in" });
  await expect(signIn).toBeVisible();
  await expect(signIn).toHaveAttribute("href", "/signin");
  const create = bar.getByRole("link", { name: "Create your site" });
  await expect(create).toBeVisible();
  await expect(create.locator("span:visible")).toHaveText("Create site");
  // on one line, inside the screen, Sign in to the left of the button
  const a = (await signIn.boundingBox())!, b = (await create.boundingBox())!;
  expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThan(4);
  expect(a.x + a.width).toBeLessThan(b.x);
  expect(b.x + b.width).toBeLessThanOrEqual(360);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await signIn.click();
  await expect(page).toHaveURL(/\/signin$/);
});

test("laptop: the full button and the section links", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const bar = page.locator("header.nav");
  await expect(bar.getByRole("link", { name: "Create your site" }).locator("span:visible")).toHaveText("Create your site");
  await expect(bar.getByRole("link", { name: "Sign in" })).toBeVisible();
  await expect(bar.getByRole("navigation", { name: "Sections" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/home-laptop.png` });
});

test("the hero reads right, and the guest demo replies the way the real site does", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await expect(page.locator(".hero-sub")).toContainText("One Tap Invites is the Indian wedding");
  const demo = page.getByTestId("rsvp-demo");
  await demo.scrollIntoViewIfNeeded();
  await expect(demo.getByRole("button", { name: /send rsvp/i })).toHaveCount(0);
  await demo.getByRole("button", { name: "We'll attend all" }).click();
  await expect(demo.getByRole("button", { name: "✓ Attending all" })).toHaveAttribute("aria-pressed", "true");
  await expect(demo.getByTestId("demo-calendar")).toContainText("Add all 3 to your calendar");
  // names already ticked; one stays home for the Mehendi
  const mehendi = demo.locator("li").filter({ hasText: "Mehendi" });
  await mehendi.getByRole("button", { name: "✓ Dadi" }).click();
  await expect(mehendi.getByRole("button", { name: "+ Dadi" })).toHaveAttribute("aria-pressed", "false");
  await demo.getByRole("group", { name: "Reply for Pheras" }).getByRole("button", { name: "Can't make it" }).click();
  await expect(demo.getByTestId("demo-calendar")).toContainText("Add both to your calendar");
  await demo.getByRole("button", { name: "Can't make any" }).click();
  await expect(demo.getByTestId("demo-calendar")).toHaveCount(0);
});
