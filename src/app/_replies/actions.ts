"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth/authz";
import { markRepliesSeen, mayMarkFamily, replySides } from "@/lib/guests/reply-changes";

const input = z.object({ weddingId: z.string().uuid(), familyId: z.string().uuid().optional() });

/**
 * "Mark all as read", or one household opened from the bell or its tag. Read
 * status is per person, so this changes nothing for anyone else. The wedding
 * is the person's own (admin names it), and a household must be on a side
 * whose guest list they may open, checked in the database.
 */
export async function markRepliesSeenAction(raw: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = input.safeParse(raw);
  if (!p.success) return { ok: false, error: "invalid input" };
  const staff = await requireRole(["committee", "couple", "admin"]);
  const weddingId = staff.role === "admin" ? p.data.weddingId : staff.weddingId;
  if (!weddingId || weddingId !== p.data.weddingId || !replySides(staff.access).length) return { ok: false, error: "forbidden" };
  if (p.data.familyId && !await mayMarkFamily(weddingId, p.data.familyId, staff.access)) return { ok: false, error: "forbidden" };
  await markRepliesSeen(staff.userId, weddingId, p.data.familyId ?? "all");
  return { ok: true };
}
