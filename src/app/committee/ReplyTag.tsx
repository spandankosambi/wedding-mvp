"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ReplyLine } from "@/lib/guests/reply-changes";
import { safeCall } from "@/lib/core/safe-call";
import { markRepliesSeenAction } from "@/app/_replies/actions";
import { ReplyLines, ReplyPill } from "@/app/_replies/ReplyBits";

/** A household's unread change, for the person looking at the list. */
export type ReplyTagInfo = { tag: "new" | "updated"; lines: ReplyLine[]; by: string[] };

/**
 * "New" or "Updated" beside a household's name: tap to see what changed,
 * then "Mark as seen" (for you only). Works for view-only access too, which
 * is why it's a link and a summary rather than buttons inside the list's
 * disabled fieldset.
 */
export function ReplyTag({ weddingId, familyId, info, compact = false }: {
  weddingId: string; familyId: string; info: ReplyTagInfo;
  /** the Guests view: just the tag, its changes on hover */
  compact?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (compact) {
    return (
      <span className="reply-tag" title={info.lines.map((l) => `${l.label}: ${l.text}`).join("\n")} data-testid="reply-tag">
        <ReplyPill tag={info.tag} />
      </span>
    );
  }
  function seen(e: React.MouseEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await safeCall(() => markRepliesSeenAction({ weddingId, familyId }));
      if (!res.ok) { setError(res.error === "forbidden" ? "Couldn't mark this one. Refresh the page and try again." : res.error); return; }
      router.refresh();
    });
  }
  return (
    <details className="reply-tag" data-testid="reply-tag">
      <summary><ReplyPill tag={info.tag} /> <span>What changed?</span></summary>
      <div className="reply-tag-body">
        <ReplyLines lines={info.lines} />
        {info.by.length > 0 && <span className="reply-tag-by">by {info.by.join(", ")}</span>}
        <a href="#" role="button" className="reply-tag-seen" onClick={seen} aria-disabled={pending}>
          {pending ? "Marking…" : "Mark as seen"}
        </a>
        {error && <span className="reply-tag-by" role="alert" style={{ color: "#b91c1c" }}>{error}</span>}
      </div>
    </details>
  );
}
