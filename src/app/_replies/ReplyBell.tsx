import { requireRole } from "@/lib/auth/authz";
import { replyFeed, replySides } from "@/lib/guests/reply-changes";
import type { SideNames } from "@/lib/site/side-names";
import { BellPanel } from "./BellPanel";

/**
 * The bell in the top bar: households that replied for the first time or
 * changed a reply since this person last looked, on the sides whose guest
 * list they may open. Never stops a page from loading: if the changes can't
 * be read, the bell simply isn't shown.
 */
export async function ReplyBell({ weddingId, admin, sideNames }: { weddingId: string; admin: boolean; sideNames: SideNames }) {
  const staff = await requireRole(["committee", "couple", "admin"]);
  const sides = replySides(staff.access);
  if (!sides.length) return null;
  let feed: Awaited<ReturnType<typeof replyFeed>>;
  try {
    feed = await replyFeed(weddingId, staff.userId, sides);
  } catch (e) {
    console.warn("[replies] couldn't load the bell:", e instanceof Error ? e.message : "unknown");
    return null;
  }
  const w = admin ? `wedding=${weddingId}&` : "";
  return (
    <BellPanel
      weddingId={weddingId}
      unread={feed.unread}
      items={feed.items.map((i) => ({
        ...i,
        sideName: sideNames[i.side],
        href: `/committee?${w}family=${i.side}#family-${i.familyId}`,
      }))}
    />
  );
}
