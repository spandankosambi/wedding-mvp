import { describe, it, expect, beforeAll } from "vitest";
import { db, migrateDb } from "@/db/client";
import { weddings, events, families, rsvps } from "@/db/schema";
import { guestNotes, guestNoteCount } from "@/lib/guests/notes";

/* Notes households leave with their RSVP: newest first, once per household,
   one side at a time, never another wedding's. */

let wid: string, other: string;
const ago = (min: number) => new Date(Date.now() - min * 60_000);

beforeAll(async () => {
  await migrateDb();
  const [w] = await db.insert(weddings).values({ slug: "notes1", brideName: "A", groomName: "B", weddingDate: new Date("2030-11-20") }).returning();
  const [o] = await db.insert(weddings).values({ slug: "notes2", brideName: "C", groomName: "D", weddingDate: new Date("2030-11-20") }).returning();
  wid = w.id; other = o.id;
  const [sangeet, pheras] = await db.insert(events).values([
    { weddingId: wid, name: "Sangeet", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 0 },
    { weddingId: wid, name: "Pheras", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 1 },
  ]).returning();
  const [theirs] = await db.insert(events).values({ weddingId: other, name: "Reception", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 0 }).returning();
  const fam = async (weddingId: string, name: string, side: "bride" | "groom") =>
    (await db.insert(families).values({ weddingId, name, side, email: `${name.split(" ")[0].toLowerCase()}@example.com`, phone: "+919876543210" }).returning())[0].id;
  const shah = await fam(wid, "Shah family", "groom");
  const rao = await fam(wid, "Rao family", "groom");
  const iyer = await fam(wid, "Iyer family", "groom");
  const mehta = await fam(wid, "Mehta family", "bride");
  const far = await fam(other, "Far family", "groom");
  await db.insert(rsvps).values([
    // the same note on two answers is shown once
    { eventId: sangeet.id, familyId: shah, status: "attending", headcount: 3, note: "Jain food please", respondedAt: ago(60) },
    { eventId: pheras.id, familyId: shah, status: "declined", headcount: 0, note: "Jain food please", respondedAt: ago(60) },
    { eventId: sangeet.id, familyId: rao, status: "attending", headcount: 2, note: "Arriving late", respondedAt: ago(5) },
    { eventId: sangeet.id, familyId: iyer, status: "attending", headcount: 2, note: null, respondedAt: ago(1) },
    { eventId: sangeet.id, familyId: mehta, status: "attending", headcount: 2, note: "Bride side note", respondedAt: ago(2) },
    { eventId: theirs.id, familyId: far, status: "attending", headcount: 2, note: "Other wedding", respondedAt: ago(1) },
  ]);
});

describe("notes from guests", () => {
  it("newest first, each household once, with its answers; no note, not listed", async () => {
    const list = await guestNotes(wid, "groom");
    expect(list.map((n) => n.name)).toEqual(["Rao family", "Shah family"]);
    expect(list[1].notes).toEqual(["Jain food please"]);
    expect(list[1].answers).toEqual([
      { event: "Sangeet", status: "attending", headcount: 3 },
      { event: "Pheras", status: "declined", headcount: 0 },
    ]);
    expect(await guestNoteCount(wid, "groom")).toBe(2);
  });
  it("each side sees only its own households' notes", async () => {
    expect((await guestNotes(wid, "bride")).map((n) => n.name)).toEqual(["Mehta family"]);
    expect(JSON.stringify(await guestNotes(wid, "groom"))).not.toContain("Bride side note");
  });
  it("another wedding's notes never appear", async () => {
    expect(JSON.stringify(await guestNotes(wid, "groom"))).not.toContain("Other wedding");
    expect((await guestNotes(other, "groom")).map((n) => n.name)).toEqual(["Far family"]);
  });
});
