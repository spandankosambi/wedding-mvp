import { describe, it, expect, beforeAll } from "vitest";
import { eq } from "drizzle-orm";
import { db, migrateDb } from "@/db/client";
import { weddings, events, families, guests, eventInvites, rsvps } from "@/db/schema";
import { generateInviteToken, tokenExpiry } from "@/lib/auth/tokens";
import { submitRsvp } from "@/lib/guests/rsvp";
import { answerOne, attendAll, declineAll, renameAttending, sameAnswer, sheetNames, tally, type Answer } from "@/lib/guests/reply-all";

/* The reply sheet's "We'll attend all", "Can't make any" and names for every
   celebration: what each sends, and that the server takes it all or nothing. */

const A = (who: string[]): Answer => ({ status: "attending", who });
const D: Answer = { status: "declined", who: [] };

describe("what the sheet sends", () => {
  const ids = ["haldi", "sangeet", "pheras"];
  it("attend all: everything attending; a celebration already attending keeps its names", () => {
    expect(attendAll(ids, { sangeet: A(["ravi"]), pheras: D }, ["ravi", "sita"])).toEqual([
      { eventId: "haldi", status: "attending", guestIds: ["ravi", "sita"] },
      { eventId: "sangeet", status: "attending", guestIds: ["ravi"] },
      { eventId: "pheras", status: "attending", guestIds: ["ravi", "sita"] },
    ]);
  });
  it("can't make any: everything declined, no names", () => {
    expect(declineAll(ids)).toEqual(ids.map((eventId) => ({ eventId, status: "declined", guestIds: [] })));
  });
  it("one celebration: attending keeps the names it had, else the sheet's", () => {
    expect(answerOne("haldi", "attending", { haldi: A(["sita"]) }, ["ravi", "sita"]).guestIds).toEqual(["sita"]);
    expect(answerOne("haldi", "attending", { haldi: D }, ["ravi"]).guestIds).toEqual(["ravi"]);
    expect(answerOne("haldi", "declined", { haldi: A(["sita"]) }, ["ravi"]).guestIds).toEqual([]);
  });
  it("names changed in the sheet go to every celebration they're attending, and no other", () => {
    expect(renameAttending(ids, { haldi: A(["ravi"]), sangeet: D, pheras: A(["ravi", "sita"]) }, ["sita"])).toEqual([
      { eventId: "haldi", status: "attending", guestIds: ["sita"] },
      { eventId: "pheras", status: "attending", guestIds: ["sita"] },
    ]);
  });
  it("counts attending, can't make it and still to reply", () => {
    expect(tally(ids, { haldi: A(["x"]), sangeet: D })).toEqual({ attending: 1, declined: 1, open: 1, total: 3 });
  });
  it("starts with the names of the first celebration they're attending, else everyone", () => {
    expect(sheetNames(ids, { sangeet: A(["sita", "gone"]) }, ["ravi", "sita"])).toEqual(["sita"]);
    expect(sheetNames(ids, { sangeet: D }, ["ravi", "sita"])).toEqual(["ravi", "sita"]);
  });
  it("the same answer, whatever order the names come in", () => {
    expect(sameAnswer(A(["a", "b"]), A(["b", "a"]))).toBe(true);
    expect(sameAnswer(A(["a"]), D)).toBe(false);
    expect(sameAnswer(undefined, D)).toBe(false);
  });
});

describe("saving them all at once: should be refused", () => {
  let haldi: string, sangeet: string, other: string;
  let mine: { token: string; id: string; m: string[] }, theirs: { token: string; id: string; m: string[] };
  async function household(name: string, invited: string[]) {
    const { token, tokenHash } = generateInviteToken();
    const [f] = await db.insert(families).values({ weddingId: wid, name, side: "bride", email: "", inviteTokenHash: tokenHash, tokenExpiresAt: tokenExpiry(new Date("2030-11-20")) }).returning();
    const m = await db.insert(guests).values([{ familyId: f.id, fullName: `${name} 1` }, { familyId: f.id, fullName: `${name} 2` }]).returning();
    await db.insert(eventInvites).values(invited.map((eventId) => ({ eventId, familyId: f.id })));
    return { token, id: f.id, m: m.map((g) => g.id) };
  }
  let wid: string;
  const saved = (familyId: string) => db.select().from(rsvps).where(eq(rsvps.familyId, familyId));

  beforeAll(async () => {
    await migrateDb();
    const [w] = await db.insert(weddings).values({ slug: "all1", brideName: "P", groomName: "S", weddingDate: new Date("2030-11-20") }).returning();
    wid = w.id;
    [haldi, sangeet, other] = (await db.insert(events).values(["Haldi", "Sangeet", "Mehendi"].map((name, i) => (
      { weddingId: wid, name, startsAt: new Date(), venueName: "V", address: "X", sortOrder: i })),
    ).returning()).map((e) => e.id);
    mine = await household("Shah", [haldi, sangeet]);
    theirs = await household("Mehta", [haldi, sangeet, other]);
  });

  it("attend all saves every celebration in one go", async () => {
    expect(await submitRsvp({ token: mine.token, responses: attendAll([haldi, sangeet], {}, mine.m) })).toEqual({ ok: true });
    expect((await saved(mine.id)).map((r) => r.status).sort()).toEqual(["attending", "attending"]);
  });
  it("a celebration they aren't invited to: nothing saved", async () => {
    expect(await submitRsvp({ token: mine.token, responses: declineAll([haldi, sangeet, other]) })).toEqual({ ok: false, error: "not invited to event" });
    expect((await saved(mine.id)).every((r) => r.status === "attending")).toBe(true);
  });
  it("another household's names: nothing saved", async () => {
    expect((await submitRsvp({ token: mine.token, responses: attendAll([haldi, sangeet], {}, theirs.m) })).ok).toBe(false);
    expect((await saved(mine.id)).every((r) => r.guestIds?.every((g) => mine.m.includes(g)))).toBe(true);
  });
  it("another household's token changes only that household", async () => {
    expect(await submitRsvp({ token: theirs.token, responses: declineAll([haldi, sangeet]) })).toEqual({ ok: true });
    expect((await saved(mine.id)).every((r) => r.status === "attending")).toBe(true);
  });
  it("a broken token: refused", async () => {
    expect(await submitRsvp({ token: "x".repeat(40), responses: declineAll([haldi]) })).toEqual({ ok: false, error: "invalid token" });
  });
});
