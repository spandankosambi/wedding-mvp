import { z } from "zod";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { weddings, events, families, guests, eventInvites, rsvps } from "@/db/schema";
import { showsTravel } from "@/lib/guests/travel";
import { getLook } from "@/lib/site/looks";
import { eventLabel, eventForSide } from "@/lib/site/sides";
import { sideNamesOf } from "@/lib/site/side-names";
import { hashToken, isExpired } from "@/lib/auth/tokens";
import { rateLimit } from "@/lib/auth/ratelimit";
import { attendeesFromCount } from "@/lib/guests/household";
import { trackReplies } from "@/lib/guests/reply-changes";

export async function getFamilyByToken(token: string) {
  const [family] = await db.select().from(families)
    .where(eq(families.inviteTokenHash, hashToken(token)));
  if (!family || isExpired(family.tokenExpiresAt)) return null;

  const [wedding] = await db.select().from(weddings).where(eq(weddings.id, family.weddingId));
  const members = await db.select().from(guests).where(eq(guests.familyId, family.id)).orderBy(guests.seq);
  const invites = await db.select().from(eventInvites).where(eq(eventInvites.familyId, family.id));
  const eventIds = invites.map((i) => i.eventId);
  const allEvents = await db.select().from(events).where(eq(events.weddingId, family.weddingId)).orderBy(events.sortOrder);
  // only what they're invited to, and only events the couple shows on the
  // site — the wedding site and this RSVP page list exactly the same ones
  const evs = allEvents.filter((e) => e.isPublished && eventIds.includes(e.id));
  const existing = await db.select().from(rsvps).where(eq(rsvps.familyId, family.id));

  return {
    family: {
      id: family.id, name: family.name, side: family.side, relation: family.relation, email: family.email,
      showTravel: showsTravel(family.showTravel, eventIds, allEvents.filter((e) => eventForSide(e.side, family.side)).map((e) => e.id)),
    },
    // the household's family's look ("both" from before the split → the bride's)
    wedding: {
      id: wedding.id, slug: wedding.slug, brideName: wedding.brideName, groomName: wedding.groomName, weddingDate: wedding.weddingDate,
      theme: (await getLook(wedding.id, family.side === "groom" ? "groom" : "bride")).theme,
    },
    members: members.map((m) => ({ id: m.id, fullName: m.fullName, ageGroup: m.ageGroup })),
    events: evs.map((e) => {
      const r = existing.find((x) => x.eventId === e.id);
      return { id: e.id, name: e.name, side: e.side, startsAt: e.startsAt, venueName: e.venueName, address: e.address, mapUrl: e.mapUrl, dressCode: e.dressCode, durationMinutes: e.durationMinutes, timeZone: e.timeZone,
        rsvp: r ? { status: r.status, headcount: r.headcount, note: r.note, guestIds: r.guestIds ?? null } : null };
    }),
  };
}

const submitSchema = z.object({
  token: z.string().min(20),
  responses: z.array(z.object({
    eventId: z.string().uuid(),
    status: z.enum(["attending", "declined"]),
    /** who is coming, by name — the form sends this; headcount follows from it */
    guestIds: z.array(z.string().uuid()).max(50).optional(),
    /** older clients sent only a number */
    headcount: z.number().int().min(0).max(50).optional(),
    note: z.string().max(500).optional(),
  })).min(1),
});

export async function submitRsvp(input: unknown, clientKey = "local"):
  Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid input" };
  const { token, responses } = parsed.data;

  if (!await rateLimit(`rsvp:${clientKey}`) || !await rateLimit(`rsvp:tok:${token.slice(0, 12)}`))
    return { ok: false, error: "too many requests" };

  const fam = await getFamilyByToken(token);
  if (!fam) return { ok: false, error: "invalid token" };

  const invitedIds = new Set(fam.events.map((e) => e.id));
  const memberIds = fam.members.map((m) => m.id);
  const members = new Set(memberIds);
  // A household can only answer for the people on its list: by name, or a
  // number no bigger than the list. Anyone missing goes in the note.
  for (const r of responses) {
    if (!invitedIds.has(r.eventId)) return { ok: false, error: "not invited to event" };
    if (r.status !== "attending") continue;
    if (r.guestIds) {
      if (r.guestIds.length < 1 || !r.guestIds.every((id) => members.has(id))) return { ok: false, error: "headcount out of range" };
    } else if (r.headcount === undefined || r.headcount < 1 || r.headcount > Math.max(memberIds.length, 1)) {
      return { ok: false, error: "headcount out of range" };
    }
  }

  // the household's own answer: shown to the couple and committee as new or updated
  await trackReplies([fam.family.id], null, async () => {
  for (const r of responses) {
    const guestIds = r.status === "declined" ? [] : r.guestIds ? [...new Set(r.guestIds)] : attendeesFromCount(r.headcount!, memberIds);
    const headcount = r.status === "declined" ? 0 : r.guestIds ? guestIds!.length : r.headcount!;
    await db.insert(rsvps)
      .values({ eventId: r.eventId, familyId: fam.family.id, status: r.status, headcount, guestIds, note: r.note || fam.events.find((e) => e.rsvp?.note)?.rsvp?.note || null })
      .onConflictDoUpdate({
        target: [rsvps.eventId, rsvps.familyId],
        // no note sent: the household's note stays as it was ("" clears it)
        set: { status: r.status, headcount, guestIds, ...(r.note !== undefined ? { note: r.note || null } : {}), respondedAt: new Date() },
      });
  }
  });
  return { ok: true };
}

/** The household's note to the family, kept with each of its answers. */
export async function saveRsvpNote(token: unknown, note: unknown, clientKey = "local"):
  Promise<{ ok: true } | { ok: false; error: string }> {
  if (typeof token !== "string" || token.length < 20 || typeof note !== "string" || note.length > 500) return { ok: false, error: "invalid input" };
  if (!await rateLimit(`rsvp:${clientKey}`) || !await rateLimit(`rsvp:tok:${token.slice(0, 12)}`)) return { ok: false, error: "too many requests" };
  const fam = await getFamilyByToken(token);
  if (!fam) return { ok: false, error: "invalid token" };
  if (!fam.events.some((e) => e.rsvp)) return { ok: false, error: "answer first" };
  // a new note counts as their latest word, so it rises to the top of the couple's notes
  await trackReplies([fam.family.id], null, () =>
    db.update(rsvps).set({ note: note.trim() || null, respondedAt: new Date() }).where(eq(rsvps.familyId, fam.family.id)));
  return { ok: true };
}

/** Per event: families invited, families who answered, heads coming. With a
    `side`, only that family's events (common + its own) and its households.
    A handful of queries in all (counted per event by the database), not two
    per event — this runs on every dashboard and section page. */
export async function getRsvpSummary(weddingId: string, side?: "bride" | "groom") {
  const [allEvents, [w], sideFams] = await Promise.all([
    db.select().from(events).where(eq(events.weddingId, weddingId)).orderBy(events.sortOrder),
    // a one-family event reads "Haldi · Pooja"
    db.select({ brideName: weddings.brideName, groomName: weddings.groomName }).from(weddings).where(eq(weddings.id, weddingId)),
    side ? db.select({ id: families.id }).from(families).where(and(eq(families.weddingId, weddingId), eq(families.side, side))) : Promise.resolve(null),
  ]);
  const evs = allEvents.filter((e) => !side || eventForSide(e.side, side));
  const names = w ? sideNamesOf(w) : undefined;
  const sideIds = sideFams ? sideFams.map((f) => f.id) : null;
  const blank = (e: (typeof evs)[number]) => ({ eventId: e.id, eventName: eventLabel(e, names), invitedFamilies: 0, responded: 0, attendingHeadcount: 0 });
  if (!evs.length || (sideIds && !sideIds.length)) return evs.map(blank);
  const evIds = evs.map((e) => e.id);
  const [invited, answered] = await Promise.all([
    db.select({ eventId: eventInvites.eventId, n: sql<number>`count(*)::int` }).from(eventInvites)
      .where(and(inArray(eventInvites.eventId, evIds), sideIds ? inArray(eventInvites.familyId, sideIds) : undefined))
      .groupBy(eventInvites.eventId),
    db.select({
      eventId: rsvps.eventId,
      n: sql<number>`count(*)::int`,
      heads: sql<number>`coalesce(sum(case when status = 'attending' then headcount else 0 end), 0)::int`,
    }).from(rsvps)
      .where(and(inArray(rsvps.eventId, evIds), sideIds ? inArray(rsvps.familyId, sideIds) : undefined))
      .groupBy(rsvps.eventId),
  ]);
  return evs.map((e) => {
    const inv = invited.find((r) => r.eventId === e.id);
    const ans = answered.find((r) => r.eventId === e.id);
    return { ...blank(e), invitedFamilies: Number(inv?.n ?? 0), responded: Number(ans?.n ?? 0), attendingHeadcount: Number(ans?.heads ?? 0) };
  });
}
