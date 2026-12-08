import type { ReplyLine } from "@/lib/guests/reply-changes";

/* Pieces shared by the bell and the guest list's New / Updated tags. */

export function ReplyPill({ tag }: { tag: "new" | "updated" }) {
  return <span className="reply-pill" data-tag={tag}>{tag === "new" ? "New" : "Updated"}</span>;
}

/** "Sangeet: Can't make it → Attending · 2", one line per celebration */
export function ReplyLines({ lines }: { lines: ReplyLine[] }) {
  return (
    <span className="reply-lines">
      {lines.map((l, n) => (
        <span key={n} className="reply-line"><strong>{l.label}:</strong> {l.text}</span>
      ))}
    </span>
  );
}

/** "just now", "12 min ago", "3 h ago", "yesterday", "4 Dec" (India time) */
export function replyWhen(iso: string, now = Date.now()): string {
  const mins = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  if (hours < 48) return "yesterday";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}
