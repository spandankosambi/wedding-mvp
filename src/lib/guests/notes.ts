import { and, desc, eq, isNotNull, ne } from "drizzle-orm";
import { db } from "@/db/client";
import { events, families, rsvps } from "@/db/schema";
import type { FamilySide } from "@/lib/site/looks";

/*
 * The notes households leave with their RSVP ("Arriving late", "Jain food"),
 * one side's at a time, newest first. A note is kept with each of the
 * household's answers, so the same words are shown once.
 */

export type GuestNote = {
  familyId: string;
  name: string;
  relation: string | null;
  phone: string | null;
  email: string | null;
  notes: string[];
  /** when they last replied with it */
  at: Date;
  answers: { event: string; status: "attending" | "declined"; headcount: number }[];
};

export async function guestNotes(weddingId: string, side: FamilySide): Promise<GuestNote[]> {
  const rows = await db
    .select({
      familyId: families.id, name: families.name, relation: families.relation, phone: families.phone, email: families.email,
      note: rsvps.note, at: rsvps.respondedAt,
    })
    .from(rsvps)
    .innerJoin(families, eq(families.id, rsvps.familyId))
    .where(and(eq(families.weddingId, weddingId), eq(families.side, side), isNotNull(rsvps.note), ne(rsvps.note, "")))
    .orderBy(desc(rsvps.respondedAt));

  const byFamily = new Map<string, GuestNote>();
  for (const r of rows) {
    const note = r.note!.trim();
    if (!note) continue;
    const g = byFamily.get(r.familyId) ?? { familyId: r.familyId, name: r.name, relation: r.relation, phone: r.phone, email: r.email, notes: [], at: r.at, answers: [] };
    if (!g.notes.includes(note)) g.notes.push(note);
    if (r.at > g.at) g.at = r.at;
    byFamily.set(r.familyId, g);
  }
  if (!byFamily.size) return [];
  // what they said for each celebration, beside their note
  const all = await db
    .select({ familyId: rsvps.familyId, event: events.name, sort: events.sortOrder, status: rsvps.status, headcount: rsvps.headcount })
    .from(rsvps).innerJoin(events, eq(events.id, rsvps.eventId)).innerJoin(families, eq(families.id, rsvps.familyId))
    .where(and(eq(families.weddingId, weddingId), eq(families.side, side)))
    .orderBy(events.sortOrder);
  for (const a of all) byFamily.get(a.familyId)?.answers.push({ event: a.event, status: a.status, headcount: a.headcount });
  return [...byFamily.values()].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** How many households on a side have left a note. */
export async function guestNoteCount(weddingId: string, side: FamilySide): Promise<number> {
  return (await guestNotes(weddingId, side)).length;
}
