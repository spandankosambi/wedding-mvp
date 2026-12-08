import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "@/db/client";
import { weddings, events, families, guests, eventInvites, rsvps, users, replyChanges } from "@/db/schema";
import { generateInviteToken, tokenExpiry } from "@/lib/auth/tokens";
import { submitRsvp, saveRsvpNote } from "@/lib/guests/rsvp";
import { submitOpenRsvp } from "@/lib/guests/open-rsvp";
import { replyFeed, replySides } from "@/lib/guests/reply-changes";
import { describeReply, sameReply } from "@/lib/guests/reply-text";
import { accessFor } from "@/lib/auth/access";
import { updateLook } from "@/lib/site/looks";

/* The reply bell: what a household changed, folded and described; read
   status per person; each side only its own; never another wedding's. The
   committee's answers go through the real server actions and their checks. */
let signedIn: Record<string, unknown> | null = null;
vi.mock("@/auth", () => ({ auth: async () => (signedIn ? { user: signedIn } : null) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const { recordRsvpAction, bulkFamilyRsvpAction } = await import("@/app/committee/actions");
const { markRepliesSeenAction } = await import("@/app/_replies/actions");

let wid: string, otherWid: string, sangeet: string, pheras: string, otherFamily: string;
let pooja: string, mother: string, uncle: string, viewer: string, noGuests: string;
const both = ["bride", "groom"] as const;

async function person(name: string, role: "couple" | "committee", side = "both", guestsLevel: "none" | "view" | "full" = "full") {
  const [u] = await db.insert(users).values({
    email: `${name.toLowerCase()}-${Math.random().toString(36).slice(2, 7)}@example.com`, name, role, weddingId: wid, side: side as "both",
    access: role === "committee" ? { site: "none", guests: guestsLevel, print: "none" } : null,
  }).returning();
  return u.id;
}
const as = async (id: string) => {
  const [u] = await db.select().from(users).where(eq(users.id, id));
  signedIn = { id: u.id, role: u.role, weddingId: u.weddingId, side: u.side, access: u.access };
};

let n = 0;
/** A household on a side, invited to the Sangeet and Pheras, with its private link. */
async function household(side: "bride" | "groom" = "bride") {
  n += 1;
  const { token, tokenHash } = generateInviteToken();
  const [f] = await db.insert(families).values({
    weddingId: wid, name: `Shah family ${n}`, side, email: "", inviteTokenHash: tokenHash, tokenExpiresAt: tokenExpiry(new Date("2030-11-20")),
  }).returning();
  const members = await db.insert(guests).values(["Ravi", "Sita", "Kiran", "Meera"].map((fullName) => ({ familyId: f.id, fullName }))).returning();
  await db.insert(eventInvites).values([{ eventId: sangeet, familyId: f.id }, { eventId: pheras, familyId: f.id }]);
  return { id: f.id, token, m: members.map((g) => g.id) };
}
const rowsFor = (familyId: string) => db.select().from(replyChanges).where(eq(replyChanges.familyId, familyId));
const itemFor = async (userId: string, familyId: string, sides: ("bride" | "groom")[] = [...both]) =>
  (await replyFeed(wid, userId, sides)).items.find((i) => i.familyId === familyId);

beforeAll(async () => {
  await migrateDb();
  const [w] = await db.insert(weddings).values({ slug: "bell1", brideName: "Pooja", groomName: "Spandan", weddingDate: new Date("2030-11-20") }).returning();
  const [o] = await db.insert(weddings).values({ slug: "bell2", brideName: "C", groomName: "D", weddingDate: new Date("2030-11-20") }).returning();
  wid = w.id; otherWid = o.id;
  [sangeet, pheras] = (await db.insert(events).values([
    { weddingId: wid, name: "Sangeet", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 0 },
    { weddingId: wid, name: "Pheras", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 1 },
  ]).returning()).map((e) => e.id);
  const [of] = await db.insert(families).values({ weddingId: otherWid, name: "Far family", side: "bride", email: "" }).returning();
  otherFamily = of.id;
  await updateLook(wid, "bride", { rsvpOpen: true, shareKey: "bk" });
  pooja = await person("Pooja", "couple");
  mother = await person("Mother", "committee", "bride");
  uncle = await person("Uncle", "committee", "groom");
  viewer = await person("Viewer", "committee", "bride", "view");
  noGuests = await person("Cousin", "committee", "bride", "none");
});

beforeEach(async () => { await as(pooja); });

describe("how a change reads", () => {
  const yes = (count: number, names: string[]) => ({ status: "attending" as const, count, names });
  const no = { status: "declined" as const, count: 0, names: [] };
  it("first answers, changes of mind, who joined and who dropped out", () => {
    expect(describeReply(null, yes(2, ["Ravi", "Sita"]))).toBe("Attending · 2 (Ravi, Sita)");
    expect(describeReply(null, no)).toBe("Can't make it");
    expect(describeReply(no, yes(2, []))).toBe("Can't make it → Attending · 2");
    expect(describeReply(yes(3, ["Ravi", "Sita", "Kiran"]), no)).toBe("Attending · 3 → Can't make it");
    expect(describeReply(yes(4, ["Ravi", "Sita", "Kiran", "Meera"]), yes(3, ["Ravi", "Sita", "Meera"]))).toBe("Attending · 4 → 3 (Kiran not coming)");
    expect(describeReply(yes(2, ["Ravi", "Sita"]), yes(2, ["Ravi", "Meera"]))).toBe("Attending · 2 (Meera added, Sita not coming)");
    expect(describeReply(yes(2, []), null)).toBe("Reply cleared (was Attending · 2)");
  });
  it("notes", () => {
    expect(describeReply(null, { note: "Jain food" })).toBe("Note: “Jain food”");
    expect(describeReply({ note: "Jain food" }, { note: "Arriving late" })).toBe("Note changed: “Arriving late”");
    expect(describeReply({ note: "Jain food" }, null)).toBe("Note removed");
  });
  it("the same answer, whatever order the names come in", () => {
    expect(sameReply(yes(2, ["Sita", "Ravi"]), yes(2, ["Ravi", "Sita"]))).toBe(true);
    expect(sameReply(yes(2, ["Ravi", "Sita"]), yes(2, ["Ravi", "Kiran"]))).toBe(false);
    expect(sameReply(null, null)).toBe(true);
  });
});

describe("recording what households change", () => {
  it("starts empty: answers from before the bell existed aren't news", async () => {
    const h = await household();
    await db.insert(rsvps).values({ eventId: sangeet, familyId: h.id, status: "attending", headcount: 2, guestIds: h.m.slice(0, 2) });
    expect(await itemFor(pooja, h.id)).toBeUndefined();
  });

  it("a first reply on the private link is New, with who's coming", async () => {
    const h = await household();
    expect(await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m }, { eventId: pheras, status: "declined" }] })).toEqual({ ok: true });
    const item = await itemFor(pooja, h.id);
    expect(item).toMatchObject({ tag: "new", unread: true, by: [] });
    expect(item!.lines).toEqual([
      { label: "Sangeet", text: "Attending · 4 (Ravi, Sita, Kiran and 1 more)" },
      { label: "Pheras", text: "Can't make it" },
    ]);
  });

  it("quick taps fold into one change, shown as the end result; undone, it disappears", async () => {
    const h = await household();
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m }] });
    // pretend that was yesterday, and Pooja saw it: the next taps are an update
    await db.update(replyChanges).set({ at: new Date(Date.now() - 86_400_000) }).where(eq(replyChanges.familyId, h.id));
    await markRepliesSeenAction({ weddingId: wid, familyId: h.id });
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m.slice(0, 3) }] });
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: [h.m[0], h.m[1], h.m[3]] }] });
    const recent = (await rowsFor(h.id)).filter((r) => r.at.getTime() > Date.now() - 3_600_000);
    expect(recent).toHaveLength(1);
    expect(recent[0].kind).toBe("update");
    const item = await itemFor(pooja, h.id);
    expect(item!.tag).toBe("updated");
    expect(item!.lines).toEqual([{ label: "Sangeet", text: "Attending · 4 → 3 (Kiran not coming)" }]);
    // back to all four: nothing changed after all
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m }] });
    expect((await rowsFor(h.id)).filter((r) => r.at.getTime() > Date.now() - 3_600_000)).toHaveLength(0);
  });

  it("someone who missed both the first reply and the change sees it once, as New, with the end result", async () => {
    const h = await household();
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m }] });
    await db.update(replyChanges).set({ at: new Date(Date.now() - 86_400_000) }).where(eq(replyChanges.familyId, h.id));
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m.slice(0, 2) }] });
    expect(await itemFor(mother, h.id)).toMatchObject({ tag: "new", lines: [{ label: "Sangeet", text: "Attending · 2 (Ravi, Sita)" }] });
  });

  it("a note sent on its own shows, without repeating unchanged answers", async () => {
    const h = await household();
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "declined" }] });
    await db.update(replyChanges).set({ at: new Date(Date.now() - 86_400_000) }).where(eq(replyChanges.familyId, h.id));
    await markRepliesSeenAction({ weddingId: wid });
    expect(await saveRsvpNote(h.token, "Sorry, travelling")).toEqual({ ok: true });
    const item = await itemFor(pooja, h.id);
    expect(item).toMatchObject({ tag: "updated", unread: true });
    expect(item!.lines).toEqual([{ label: "Note", text: "Note: “Sorry, travelling”" }]);
  });

  it("a reply through the shared link is a new household, New on the list", async () => {
    const r = await submitOpenRsvp({ slug: "bell1", name: "Walk-in Joshis", phone: "9876500001", k: "bk",
      responses: [{ eventId: sangeet, status: "attending", headcount: 2 }] }, "bell-v1");
    expect(r.ok).toBe(true);
    const [f] = await db.select().from(families).where(eq(families.name, "Walk-in Joshis"));
    expect(await itemFor(pooja, f.id)).toMatchObject({ tag: "new", lines: [{ label: "Sangeet", text: "Attending · 2 (Walk-in Joshis)" }] });
  });

  it("an answer the committee records is named, and isn't news to the one who made it", async () => {
    const h = await household();
    await as(mother);
    expect(await recordRsvpAction({ weddingId: wid, familyId: h.id, responses: [{ eventId: sangeet, status: "attending", guestIds: h.m.slice(0, 2) }] })).toEqual({ ok: true });
    expect(await itemFor(mother, h.id)).toMatchObject({ unread: false, by: ["you"] });
    expect(await itemFor(pooja, h.id)).toMatchObject({ unread: true, tag: "new", by: ["Mother"] });
  });

  it("marking several households at once records each of them", async () => {
    const a = await household(), b = await household();
    expect((await bulkFamilyRsvpAction({ weddingId: wid, familyIds: [a.id, b.id], eventIds: [pheras], answer: "declined" })).ok).toBe(true);
    expect((await itemFor(mother, a.id))!.lines).toEqual([{ label: "Pheras", text: "Can't make it" }]);
    expect((await itemFor(mother, b.id))!.by).toEqual(["Pooja"]);
  });

  it("a refused change records nothing", async () => {
    const h = await household("groom");
    await as(mother); // bride's side only
    expect(await recordRsvpAction({ weddingId: wid, familyId: h.id, responses: [{ eventId: sangeet, status: "declined", guestIds: [] }] })).toEqual({ ok: false, error: "forbidden" });
    expect(await rowsFor(h.id)).toHaveLength(0);
  });
});

describe("read status is per person", () => {
  it("one person marking all as read leaves it new for everyone else; a later change is new again", async () => {
    const h = await household();
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "declined" }] });
    expect(await markRepliesSeenAction({ weddingId: wid })).toEqual({ ok: true });
    expect((await itemFor(pooja, h.id))!.unread).toBe(false);
    expect((await itemFor(mother, h.id))!.unread).toBe(true);
    await new Promise((r) => setTimeout(r, 5));
    await submitRsvp({ token: h.token, responses: [{ eventId: pheras, status: "attending", guestIds: [h.m[0]] }] });
    const again = await itemFor(pooja, h.id);
    expect(again!.unread).toBe(true);
    // only what's new to them
    expect(again!.lines.map((l) => l.label)).toEqual(["Pheras"]);
  });

  it("opening one household marks just that one", async () => {
    const a = await household(), b = await household();
    for (const h of [a, b]) await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "declined" }] });
    await as(mother);
    expect(await markRepliesSeenAction({ weddingId: wid, familyId: a.id })).toEqual({ ok: true });
    expect((await itemFor(mother, a.id))!.unread).toBe(false);
    expect((await itemFor(mother, b.id))!.unread).toBe(true);
  });

  it("view-only access can still mark what it has seen", async () => {
    const h = await household();
    await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "declined" }] });
    await as(viewer);
    expect(await markRepliesSeenAction({ weddingId: wid, familyId: h.id })).toEqual({ ok: true });
  });
});

describe("who sees what", () => {
  it("each side sees only its own households", async () => {
    const g = await household("groom"), b = await household("bride");
    for (const h of [g, b]) await submitRsvp({ token: h.token, responses: [{ eventId: sangeet, status: "declined" }] });
    const [u] = await db.select().from(users).where(eq(users.id, uncle));
    const sides = replySides(accessFor({ role: "committee", side: u.side, access: u.access }));
    expect(sides).toEqual(["groom"]);
    expect(await itemFor(uncle, g.id, sides)).toBeDefined();
    expect(await itemFor(uncle, b.id, sides)).toBeUndefined();
  });
  it("no guest list, no bell", () => {
    expect(replySides(accessFor({ role: "committee", side: "bride", access: { site: "full", guests: "none", print: "none" } }))).toEqual([]);
  });
  it("another wedding's changes never appear", async () => {
    expect(JSON.stringify(await replyFeed(wid, pooja, [...both]))).not.toContain("Far family");
  });
});

describe("marking as seen: should be refused", () => {
  it("another wedding", async () => {
    expect(await markRepliesSeenAction({ weddingId: otherWid })).toEqual({ ok: false, error: "forbidden" });
  });
  it("a household from another wedding", async () => {
    expect(await markRepliesSeenAction({ weddingId: wid, familyId: otherFamily })).toEqual({ ok: false, error: "forbidden" });
  });
  it("a household on the other side", async () => {
    const g = await household("groom");
    await as(mother);
    expect(await markRepliesSeenAction({ weddingId: wid, familyId: g.id })).toEqual({ ok: false, error: "forbidden" });
  });
  it("someone with no access to the guest list", async () => {
    await as(noGuests);
    expect(await markRepliesSeenAction({ weddingId: wid })).toEqual({ ok: false, error: "forbidden" });
  });
  it("not signed in", async () => {
    signedIn = null;
    await expect(markRepliesSeenAction({ weddingId: wid })).rejects.toThrow();
  });
  it("nonsense input", async () => {
    expect(await markRepliesSeenAction({ weddingId: "nope" })).toEqual({ ok: false, error: "invalid input" });
  });
});
