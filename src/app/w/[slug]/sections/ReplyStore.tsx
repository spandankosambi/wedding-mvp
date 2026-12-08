"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { submitRsvpAction } from "@/app/rsvp/actions";
import { safeCall } from "@/lib/core/safe-call";
import type { Answer, Response } from "@/lib/guests/reply-all";

/*
 * One household's replies, shared by everything on their invitation that
 * shows or changes them: the buttons under each celebration, the reply
 * sheet, the note, and the bar at the bottom. Whatever one saves, the
 * others show at once.
 */

export type SheetEvent = { id: string; name: string; when: string; venue: string };

type Saved = { ok: true; emailedTo: string | null } | { ok: false; error: string };
type Store = {
  token: string;
  familyName: string;
  members: { id: string; fullName: string }[];
  events: SheetEvent[];
  answers: Record<string, Answer | undefined>;
  note: string;
  /** a celebration's answer saved from under it */
  setSaved: (eventId: string, a: Answer) => void;
  setNote: (note: string) => void;
  /** save several answers in one go (one request, for patchy data) */
  saveMany: (responses: Response[]) => Promise<Saved>;
  open: boolean;
  setOpen: (open: boolean) => void;
};

const Ctx = createContext<Store | null>(null);

/** The household's replies, or null outside a personal invitation. */
export const useReplies = () => useContext(Ctx);

/** Plain words for a reply that didn't save. */
export function replyMessage(error: string): string {
  if (error === "too many requests") return "A little too fast. Wait a minute, then tap again.";
  if (error === "invalid token") return "This invitation link has been replaced. Open the newest one from the family.";
  return "Not saved. Check your internet and tap again.";
}

export function ReplyProvider({ token, familyName, members, events, initial, note: initialNote, children }: {
  token: string;
  familyName: string;
  members: { id: string; fullName: string }[];
  events: SheetEvent[];
  initial: Record<string, { status: "attending" | "declined"; guestIds: string[] | null }>;
  note: string;
  children: React.ReactNode;
}) {
  const everyone = members.map((m) => m.id);
  const [answers, setAnswers] = useState<Record<string, Answer | undefined>>(() => Object.fromEntries(
    Object.entries(initial).map(([id, r]) => [id, {
      status: r.status,
      // an answer without names (from before names were ticked) means everyone
      who: r.status === "attending" ? (r.guestIds?.filter((g) => everyone.includes(g)).length ? r.guestIds.filter((g) => everyone.includes(g)) : everyone) : [],
    }]),
  ));
  const [note, setNote] = useState(initialNote);
  const [open, setOpen] = useState(false);

  const setSaved = useCallback((eventId: string, a: Answer) => setAnswers((x) => ({ ...x, [eventId]: a })), []);
  const saveMany = useCallback(async (responses: Response[]): Promise<Saved> => {
    if (!responses.length) return { ok: true, emailedTo: null };
    const res = await safeCall(() => submitRsvpAction({ token, responses }));
    if (res.ok) {
      setAnswers((x) => ({ ...x, ...Object.fromEntries(responses.map((r) => [r.eventId, { status: r.status, who: r.guestIds }])) }));
    }
    return res;
  }, [token]);

  const store = useMemo<Store>(() => ({ token, familyName, members, events, answers, note, setSaved, setNote, saveMany, open, setOpen }),
    [token, familyName, members, events, answers, note, setSaved, saveMany, open]);
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}
