"use client";

import { useEffect, useState } from "react";
import { tally } from "@/lib/guests/reply-all";
import { useReplies } from "./ReplyStore";

/**
 * Shown when a household opens the site from their personal invitation:
 * greets them and keeps their reply sheet one tap away while they look around.
 * Steps aside while the RSVP section itself is on screen, so the two
 * buttons never sit on top of each other.
 */
export function InviteBar({ familyName }: { familyName: string }) {
  const [hidden, setHidden] = useState(false);
  const store = useReplies();
  const t = store ? tally(store.events.map((e) => e.id), store.answers) : null;
  const label = !t || t.open === t.total ? "Reply" : t.open ? `Your replies · ${t.total - t.open} of ${t.total}` : "Your replies";
  const away = hidden || !!store?.open;

  useEffect(() => {
    // out of the way while they're replying (the celebrations) or on the RSVP section
    const els = ["celebrations", "rsvp"].map((id) => document.getElementById(id)).filter((x): x is HTMLElement => !!x);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Set<Element>();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) (e.isIntersecting ? seen.add(e.target) : seen.delete(e.target));
      setHidden(seen.size > 0);
    }, { threshold: 0.05 });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div
      data-testid="invite-bar"
      inert={away}
      className="fixed inset-x-0 bottom-0 z-40 flex justify-center px-4 transition-all duration-300"
      style={{
        paddingBottom: "max(1rem, env(safe-area-inset-bottom))",
        transform: away ? "translateY(120%)" : "none",
        opacity: away ? 0 : 1,
      }}
    >
      <div
        className="flex w-full max-w-md items-center justify-between gap-3 rounded-full py-2 pl-5 pr-2"
        style={{
          background: "var(--surface)",
          border: "1px solid var(--hairline)",
          color: "var(--ink)",
          boxShadow: "0 10px 30px rgba(0,0,0,0.18)",
        }}
      >
        <span className="min-w-0 truncate text-sm">
          Dear <strong>{familyName}</strong>
          <span className="hidden sm:inline">, you&apos;re invited</span>
        </span>
        {/* opens the reply sheet: every celebration, attend all or none, in one place */}
        <button
          type="button"
          onClick={() => store?.setOpen(true)}
          className="shrink-0 rounded-full px-5 py-2.5 text-xs uppercase tracking-[0.18em] transition-opacity hover:opacity-90"
          style={{ background: "var(--accent)", color: "var(--surface)" }}
          data-testid="invite-bar-reply"
        >
          {label}
        </button>
      </div>
    </div>
  );
}
