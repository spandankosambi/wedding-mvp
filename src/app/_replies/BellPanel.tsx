"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import type { ReplyItem } from "@/lib/guests/reply-changes";
import { safeCall } from "@/lib/core/safe-call";
import { markRepliesSeenAction } from "./actions";
import { ReplyLines, ReplyPill, replyWhen } from "./ReplyBits";

type Item = ReplyItem & { sideName: string; href: string };

/**
 * The bell and its list. On a laptop the list drops down under the bell; on
 * a phone it covers the screen, with a Close button at the top. Tapping a
 * household marks it seen (for you only) and opens it on the guest list.
 */
export function BellPanel({ weddingId, unread, items }: { weddingId: string; unread: number; items: Item[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // the list hangs from the bell; it lives at the page's top level because
  // the top bar's blur would otherwise trap it (and a phone's full screen)
  const [at, setAt] = useState<{ top: number; right: number } | null>(null);

  function toggle() {
    const r = box.current?.getBoundingClientRect();
    if (r) setAt({ top: r.bottom + 6, right: Math.max(8, window.innerWidth - r.right) });
    setOpen((v) => !v);
  }

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  function go(i: Item) {
    setError(null);
    startTransition(async () => {
      // even if marking fails, the household still opens
      if (i.unread) await safeCall(() => markRepliesSeenAction({ weddingId, familyId: i.familyId }));
      setOpen(false);
      router.push(i.href);
      router.refresh();
    });
  }

  function allRead() {
    setError(null);
    startTransition(async () => {
      const res = await safeCall(() => markRepliesSeenAction({ weddingId }));
      if (!res.ok) { setError(res.error === "forbidden" ? "You can't mark these replies from this account." : res.error); return; }
      router.refresh();
    });
  }

  const fresh = items.filter((i) => i.unread);
  const earlier = items.filter((i) => !i.unread);
  const row = (i: Item) => (
    <li key={i.familyId}>
      <button type="button" className="reply-item" data-unread={i.unread || undefined} onClick={() => go(i)} disabled={pending}>
        <span className="reply-item-head">
          <span className="reply-item-name">{i.name}</span>
          <ReplyPill tag={i.tag} />
        </span>
        <span className="reply-item-meta">
          {i.sideName}&apos;s side · <span suppressHydrationWarning>{replyWhen(i.at)}</span>{i.by.length > 0 && <> · by {i.by.join(", ")}</>}
        </span>
        <ReplyLines lines={i.lines} />
      </button>
    </li>
  );

  return (
    <div className="reply-bell" ref={box}>
      <button
        type="button"
        className="reply-bell-button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={unread ? `Replies: ${unread} new or updated` : "Replies: nothing new"}
        title={unread ? `${unread} household${unread === 1 ? "" : "s"} replied or changed a reply` : "Replies"}
        onClick={toggle}
        data-testid="reply-bell"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" />
          <path d="M10 19a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && <span className="reply-bell-count" data-testid="reply-bell-count">{unread > 99 ? "99+" : unread}</span>}
      </button>

      {open && createPortal(
        <div ref={panel} className="reply-panel" role="dialog" aria-label="Replies" data-testid="reply-panel"
          style={at ? ({ "--reply-top": `${at.top}px`, "--reply-right": `${at.right}px` } as React.CSSProperties) : undefined}>
          <div className="reply-panel-head">
            <p className="reply-panel-title">Replies</p>
            {fresh.length > 0 && (
              <button type="button" className="portal-button-secondary" onClick={allRead} disabled={pending}>Mark all as read</button>
            )}
            <button type="button" className="reply-panel-close" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          </div>
          {error && <p className="reply-panel-error" role="alert">{error}</p>}
          <div className="reply-panel-body" aria-busy={pending}>
            {items.length === 0 ? (
              <p className="reply-panel-empty">
                Nothing new yet. When a family replies, or changes a reply, it shows up here.
              </p>
            ) : (
              <>
                {fresh.length === 0 && <p className="reply-panel-empty">You&apos;re all caught up.</p>}
                {fresh.length > 0 && <ul className="reply-list">{fresh.map(row)}</ul>}
                {earlier.length > 0 && (
                  <>
                    <p className="reply-panel-earlier">Earlier</p>
                    <ul className="reply-list">{earlier.map(row)}</ul>
                  </>
                )}
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
