import type { ReplySnap } from "@/db/schema";

/* How a change in a household's reply reads in the bell and under a New /
   Updated tag: "Can't make it → Attending · 2", "Attending · 4 → 3 (Kiran
   not coming)". Pure, so the screens and the tests share it. */

export type NoteSnap = { note: string };
type Snap = ReplySnap | NoteSnap | null;

const isNote = (s: Snap): s is NoteSnap => !!s && "note" in s;

/** two answers (or two notes) that read the same */
export function sameReply(a: Snap, b: Snap): boolean {
  if (!a || !b) return !a && !b;
  if (isNote(a) || isNote(b)) return isNote(a) && isNote(b) && a.note.trim() === b.note.trim();
  if (a.status !== b.status || a.count !== b.count) return false;
  const x = [...a.names].sort(), y = [...b.names].sort();
  return x.length === y.length && x.every((n, i) => n === y[i]);
}

const answer = (s: ReplySnap) => (s.status === "attending" ? `Attending · ${s.count}` : "Can't make it");
const list = (names: string[]) => (names.length <= 3 ? names.join(", ") : `${names.slice(0, 3).join(", ")} and ${names.length - 3} more`);
const quote = (t: string) => `“${t.length > 120 ? `${t.slice(0, 117).trimEnd()}…` : t}”`;

export function describeReply(before: Snap, after: Snap): string {
  if (isNote(before) || isNote(after)) {
    const b = isNote(before) ? before.note.trim() : "", a = isNote(after) ? after.note.trim() : "";
    if (!a) return "Note removed";
    return b ? `Note changed: ${quote(a)}` : `Note: ${quote(a)}`;
  }
  if (!after) return before ? `Reply cleared (was ${answer(before)})` : "Reply cleared";
  if (!before) {
    return after.status === "attending" && after.names.length ? `${answer(after)} (${list(after.names)})` : answer(after);
  }
  if (before.status !== after.status) return `${answer(before)} → ${answer(after)}`;
  if (after.status === "declined") return answer(after);
  // still attending: who joined, who dropped out
  const added = after.names.filter((n) => !before.names.includes(n));
  const dropped = before.names.filter((n) => !after.names.includes(n));
  const who = [added.length ? `${list(added)} added` : "", dropped.length ? `${list(dropped)} not coming` : ""].filter(Boolean).join(", ");
  const count = before.count === after.count ? answer(after) : `Attending · ${before.count} → ${after.count}`;
  return who ? `${count} (${who})` : count;
}
