"use client";

import { useState, useTransition } from "react";
import { saveRsvpNoteAction } from "@/app/rsvp/actions";
import { safeCall } from "@/lib/core/safe-call";
import { useReplies } from "./ReplyStore";

/** The household's note to the family, under the RSVP heading. */
export function ReplyNote({ token, initial, className = "mx-auto mt-10 max-w-xl" }: { token: string; initial: string; className?: string }) {
  const [note, setNote] = useState(initial);
  const [kept, setKept] = useState(initial);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  // the same note sits in the reply sheet and the RSVP section: one sent from either shows in both
  const store = useReplies();
  const shared = store?.note;
  const [seen, setSeen] = useState(shared);
  if (shared !== seen) {
    setSeen(shared);
    if (shared !== undefined && note.trim() === kept.trim()) { setNote(shared); setKept(shared); }
  }
  const send = () => start(async () => {
    const r = await safeCall(() => saveRsvpNoteAction(token, note));
    if (r.ok) { setKept(note); store?.setNote(note); setMsg({ ok: true, text: "Note sent to the family." }); }
    else setMsg({ ok: false, text: r.error === "answer first" ? "Reply to a celebration first, then send your note." : r.error === "too many requests" ? "A little too fast. Wait a minute, then try again." : "Not sent. Check your internet and try again." });
  });
  return (
    <div className={`${className} text-left`} data-testid="reply-note">
      <label className="block">
        <span className="kicker">A note for the family (optional)</span>
        <textarea value={note} onChange={(e) => { setNote(e.target.value); setMsg(null); }} maxLength={500} rows={3}
          placeholder="Someone missing from the list? Dietary needs, arrival times, wheelchair access…"
          className="mt-3 w-full resize-none p-4 text-sm outline-none"
          style={{ background: "transparent", border: "1px solid currentColor", color: "inherit" }} />
      </label>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={send} disabled={pending || note.trim() === kept.trim()}
          className="min-h-[44px] rounded-full px-6 py-2.5 text-sm transition-opacity disabled:opacity-40"
          style={{ border: "1px solid currentColor" }}>
          {pending ? "Sending…" : "Send note"}
        </button>
        {msg && <span className="text-xs" role={msg.ok ? "status" : "alert"} style={{ opacity: 0.85 }}>{msg.text}</span>}
      </div>
    </div>
  );
}
