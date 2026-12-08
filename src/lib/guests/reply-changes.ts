import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { db } from "@/db/client";
import { events, families, guests, replyChanges, replySeen, rsvps, users, type ReplySnap } from "@/db/schema";
import type { FamilySide } from "@/lib/site/looks";
import { allows, type Access } from "@/lib/auth/access";
import { describeReply, sameReply, type NoteSnap } from "@/lib/guests/reply-text";

/*
 * The reply bell. Every path that changes a household's answers (its own
 * link, the family's shared link, the committee answering on its behalf)
 * snapshots the household before and after, and what differs is written to
 * reply_changes. Each person then sees what changed since they last looked:
 * read status is per person (reply_seen), and your own changes never count
 * as new for you.
 *
 * Quick changes by the same person within FOLD_MINUTES fold into one row
 * ("4 → 3", not four taps), and a change undone again disappears. Recording
 * never stands in the way of the reply itself: a failure is logged and the
 * answer stays saved.
 */

const FOLD_MINUTES = 30;
/** how far back the bell looks */
const FEED_DAYS = 30;

/** who made a change: a signed-in person, or null for the household itself */
export type ReplyBy = { userId: string; name: string } | null;

type FamilyState = { weddingId: string; answers: Map<string, ReplySnap>; note: string };

/** The household's answers as they stand, by celebration, with who is coming by name. */
export async function snapshotReplies(familyIds: string[]): Promise<Map<string, FamilyState>> {
  const ids = [...new Set(familyIds)];
  const out = new Map<string, FamilyState>();
  if (!ids.length) return out;
  const [fams, rows, people] = await Promise.all([
    db.select({ id: families.id, weddingId: families.weddingId }).from(families).where(inArray(families.id, ids)),
    db.select().from(rsvps).where(inArray(rsvps.familyId, ids)),
    db.select({ id: guests.id, fullName: guests.fullName }).from(guests).where(inArray(guests.familyId, ids)),
  ]);
  const nameOf = new Map(people.map((g) => [g.id, g.fullName]));
  for (const f of fams) out.set(f.id, { weddingId: f.weddingId, answers: new Map(), note: "" });
  for (const r of rows) {
    const s = out.get(r.familyId);
    if (!s) continue;
    const names = r.status === "attending" ? (r.guestIds ?? []).map((id) => nameOf.get(id)).filter((n): n is string => !!n) : [];
    s.answers.set(r.eventId, { status: r.status, count: r.status === "attending" ? r.headcount : 0, names });
    // the note is kept with each of the household's answers; any one will do
    if (!s.note && r.note?.trim()) s.note = r.note.trim();
  }
  return out;
}

/** Compare with the snapshot taken before, and write down what changed. */
export async function logReplyChanges(before: Map<string, FamilyState>, familyIds: string[], by: ReplyBy): Promise<void> {
  try {
    const after = await snapshotReplies(familyIds);
    for (const [familyId, now] of after) {
      const was = before.get(familyId) ?? { weddingId: now.weddingId, answers: new Map<string, ReplySnap>(), note: "" };
      // a household that had answered nothing at all is replying for the first time
      const kind = was.answers.size === 0 ? "new" : "update";
      const eventIds = new Set([...was.answers.keys(), ...now.answers.keys()]);
      for (const eventId of eventIds) {
        const b = was.answers.get(eventId) ?? null, a = now.answers.get(eventId) ?? null;
        if (!sameReply(b, a)) await record(now.weddingId, familyId, eventId, kind, b, a, by);
      }
      if (was.note !== now.note) {
        await record(now.weddingId, familyId, null, kind, was.note ? { note: was.note } : null, now.note ? { note: now.note } : null, by);
      }
    }
  } catch (e) {
    // never the guests' names or answers in the log
    console.warn("[replies] couldn't record a change:", e instanceof Error ? e.message : "unknown");
  }
}

/** Snapshot, run the change, then record what it did. */
export async function trackReplies<T>(familyIds: string[], by: ReplyBy, run: () => Promise<T>): Promise<T> {
  let before: Map<string, FamilyState> | null = null;
  // recording is best-effort; without a "before" there's nothing to compare
  try { before = await snapshotReplies(familyIds); } catch { /* the reply still saves */ }
  const result = await run();
  if (before) await logReplyChanges(before, familyIds, by);
  return result;
}

async function record(weddingId: string, familyId: string, eventId: string | null, kind: "new" | "update",
  before: ReplySnap | NoteSnap | null, after: ReplySnap | NoteSnap | null, by: ReplyBy) {
  const since = new Date(Date.now() - FOLD_MINUTES * 60_000);
  const [recent] = await db.select().from(replyChanges)
    .where(and(
      eq(replyChanges.familyId, familyId),
      eventId ? eq(replyChanges.eventId, eventId) : isNull(replyChanges.eventId),
      by ? eq(replyChanges.byUserId, by.userId) : isNull(replyChanges.byUserId),
      gt(replyChanges.at, since),
    ))
    .orderBy(desc(replyChanges.at)).limit(1);
  if (recent) {
    // back to how it was: nothing to tell anyone
    if (sameReply(recent.before ?? null, after)) await db.delete(replyChanges).where(eq(replyChanges.id, recent.id));
    else await db.update(replyChanges).set({ after, at: new Date() }).where(eq(replyChanges.id, recent.id));
    return;
  }
  await db.insert(replyChanges).values({ weddingId, familyId, eventId, kind, before, after, byUserId: by?.userId ?? null, byName: by?.name ?? null, at: new Date() });
}

/** The households these guests belong to, in this wedding only. */
export async function familiesOfGuests(weddingId: string, guestIds: string[]): Promise<string[]> {
  const ids = guestIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!ids.length) return [];
  const rows = await db.select({ familyId: guests.familyId }).from(guests)
    .innerJoin(families, eq(families.id, guests.familyId))
    .where(and(eq(families.weddingId, weddingId), inArray(guests.id, ids)));
  return [...new Set(rows.map((r) => r.familyId))];
}

/** A signed-in person as the bell names them: their name, else the part of their email before the @. */
export async function replyByUser(userId: string): Promise<ReplyBy> {
  try {
    const [u] = await db.select({ name: users.name, email: users.email }).from(users).where(eq(users.id, userId));
    if (u) return { userId, name: u.name?.trim() || u.email.split("@")[0] };
  } catch { /* naming is best-effort; the answer still saves */ }
  return { userId, name: "someone" };
}

/* ── Reading: the bell and the tags ───────────────────────────────── */

/** The families whose replies this person may see: those whose guest list they can open. */
export const replySides = (a: Access): FamilySide[] => (["bride", "groom"] as const).filter((s) => allows(a, "guests", s, "view"));

/** Is this household in this wedding, on a side this person may see? Checked in the database. */
export async function mayMarkFamily(weddingId: string, familyId: string, a: Access): Promise<boolean> {
  const sides = replySides(a);
  if (!sides.length || !/^[0-9a-f-]{36}$/i.test(familyId)) return false;
  const [f] = await db.select({ id: families.id }).from(families)
    .where(and(eq(families.id, familyId), eq(families.weddingId, weddingId), inArray(families.side, sides)));
  return !!f;
}

export type ReplyLine = { label: string; text: string };
export type ReplyItem = {
  familyId: string;
  name: string;
  side: FamilySide;
  tag: "new" | "updated";
  /** changed since this person last looked */
  unread: boolean;
  at: string;
  /** the people who made the changes for the household ("you" for yourself); empty when the household replied itself */
  by: string[];
  lines: ReplyLine[];
};

/**
 * The changes one person may see: households on the given sides of this
 * wedding, newest first, each with what changed. Unread ones show only what
 * is new to them; read ones (kept for a while, greyed) show everything.
 */
export async function replyFeed(weddingId: string, userId: string, sides: FamilySide[], limit = 40):
  Promise<{ unread: number; items: ReplyItem[] }> {
  if (!sides.length) return { unread: 0, items: [] };
  const since = new Date(Date.now() - FEED_DAYS * 86_400_000);
  const [rows, seen] = await Promise.all([
    db.select({
      id: replyChanges.id, familyId: replyChanges.familyId, eventId: replyChanges.eventId, kind: replyChanges.kind, before: replyChanges.before, after: replyChanges.after,
      byUserId: replyChanges.byUserId, byName: replyChanges.byName, at: replyChanges.at,
      name: families.name, side: families.side, event: events.name, sort: events.sortOrder,
    })
      .from(replyChanges)
      .innerJoin(families, eq(families.id, replyChanges.familyId))
      .leftJoin(events, eq(events.id, replyChanges.eventId))
      // pinned to this wedding and the sides this person works, in the query itself
      .where(and(eq(replyChanges.weddingId, weddingId), eq(families.weddingId, weddingId), inArray(families.side, sides), gt(replyChanges.at, since)))
      .orderBy(desc(replyChanges.at)),
    db.select().from(replySeen).where(and(eq(replySeen.userId, userId), eq(replySeen.weddingId, weddingId))),
  ]);
  const seenAt = new Map(seen.map((s) => [s.scope, s.at.getTime()]));
  const all = seenAt.get("all") ?? 0;
  const isUnread = (r: (typeof rows)[number]) =>
    r.byUserId !== userId && r.at.getTime() > Math.max(all, seenAt.get(r.familyId) ?? 0);

  const groups = new Map<string, (typeof rows)[number][]>();
  for (const r of rows) groups.set(r.familyId, [...(groups.get(r.familyId) ?? []), r]);
  const items: ReplyItem[] = [];
  for (const [familyId, rs] of groups) {
    const unreadRows = rs.filter(isUnread);
    const shown = unreadRows.length ? unreadRows : rs;
    // several changes to one celebration read as one: from the first "before" to the latest "after"
    const byEvent = new Map<string, (typeof rows)[number][]>();
    for (const r of shown) byEvent.set(r.eventId ?? "note", [...(byEvent.get(r.eventId ?? "note") ?? []), r]);
    const lines = [...byEvent.values()]
      // celebrations in the order of the day, the note last
      .sort((a, b) => (a[0].sort ?? 1e9) - (b[0].sort ?? 1e9))
      .map((list) => ({ first: list[list.length - 1], last: list[0] })) // newest first
      .filter(({ first, last }) => !sameReply(first.before ?? null, last.after ?? null))
      .map(({ first, last }) => ({ label: last.event ?? "Note", text: describeReply(first.before ?? null, last.after ?? null) }));
    if (!lines.length) continue;
    items.push({
      familyId,
      name: rs[0].name,
      side: rs[0].side === "groom" ? "groom" : "bride",
      tag: shown.some((r) => r.kind === "new") ? "new" : "updated",
      unread: unreadRows.length > 0,
      at: shown[0].at.toISOString(),
      by: [...new Set(shown.filter((r) => r.byUserId || r.byName).map((r) => (r.byUserId === userId ? "you" : r.byName ?? "someone")))],
      lines,
    });
  }
  // unread first, then newest
  items.sort((a, b) => Number(b.unread) - Number(a.unread) || b.at.localeCompare(a.at));
  return { unread: items.filter((i) => i.unread).length, items: items.slice(0, limit) };
}

/** Mark the changes as seen by this person: all of them, or one household's. */
export async function markRepliesSeen(userId: string, weddingId: string, scope: "all" | string): Promise<void> {
  const at = new Date();
  await db.insert(replySeen).values({ userId, weddingId, scope, at })
    .onConflictDoUpdate({ target: [replySeen.userId, replySeen.weddingId, replySeen.scope], set: { at } });
}
