"use client";

import { useEffect, useRef, useState } from "react";
import { submitRsvpAction } from "@/app/rsvp/actions";
import { googleCalendarLink } from "@/lib/email/calendar";
import { safeCall } from "@/lib/core/safe-call";
import { sameAnswer } from "@/lib/guests/reply-all";
import { replyMessage, useReplies } from "./ReplyStore";

/*
 * A household's reply to one celebration, right under it on the wedding
 * site (their private invitation link only). Each tap saves at once; ticking
 * names waits a moment so a few quick taps make one save.
 */

export type ReplyEvent = {
  id: string; name: string; startsAtISO: string; timeZone?: string | null;
  venueName: string; address: string; mapUrl?: string | null; durationMinutes?: number; dressCode?: string | null;
};
type Status = "attending" | "declined" | null;
type Saved = { status: Status; who: string[] };
type State = "idle" | "saving" | "saved" | "failed";

const TICK_WAIT = 900;


export function EventReply({ token, event, members, couple, initial }: {
  token: string;
  event: ReplyEvent;
  members: { id: string; fullName: string }[];
  /** "Pooja & Spandan", for the calendar entry */
  couple: string;
  initial: { status: "attending" | "declined"; guestIds: string[] | null } | null;
}) {
  const everyone = members.map((m) => m.id);
  const start: Saved = {
    status: initial?.status ?? null,
    who: initial?.status === "attending" && initial.guestIds?.length ? initial.guestIds.filter((id) => everyone.includes(id)) : everyone,
  };
  const [status, setStatus] = useState<Status>(start.status);
  const [who, setWho] = useState<string[]>(start.who);
  const [saved, setSaved] = useState<Saved>(start);
  const [state, setState] = useState<State>("idle");
  const [error, setError] = useState<string | null>(null);
  const [emailedTo, setEmailedTo] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(0);

  // answered from the reply sheet: show it here too
  const store = useReplies();
  const shared = store?.answers[event.id];
  const [seen, setSeen] = useState(shared);
  if (shared !== seen) {
    setSeen(shared);
    if (shared && !sameAnswer(shared, saved.status ? { status: saved.status, who: saved.who } : undefined)) {
      if (timer.current) clearTimeout(timer.current);
      setStatus(shared.status);
      if (shared.status === "attending") setWho(shared.who);
      setSaved({ status: shared.status, who: shared.status === "attending" ? shared.who : saved.who });
      setState("saved");
      setError(null);
    }
  }

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const save = async (next: Saved) => {
    if (next.status === null) return;
    if (next.status === "attending" && next.who.length === 0) return; // waits for a name, or "Can't make it"
    const mine = ++latest.current;
    setState("saving");
    setError(null);
    const res = await safeCall(() => submitRsvpAction({
      token,
      responses: [{ eventId: event.id, status: next.status!, guestIds: next.status === "attending" ? next.who : [] }],
    }));
    if (mine !== latest.current) return; // a newer tap is on its way
    if (res.ok) {
      setSaved(next);
      setState("saved");
      store?.setSaved(event.id, { status: next.status, who: next.status === "attending" ? next.who : [] });
      if (res.emailedTo) setEmailedTo(res.emailedTo);
    } else {
      setState("failed");
      setError(replyMessage(res.error));
    }
  };

  const choose = (s: "attending" | "declined") => {
    if (timer.current) clearTimeout(timer.current);
    setStatus(s);
    void save({ status: s, who });
  };
  const toggle = (id: string) => {
    const next = who.includes(id) ? who.filter((x) => x !== id) : [...who, id];
    setWho(next);
    if (timer.current) clearTimeout(timer.current);
    setState("idle");
    timer.current = setTimeout(() => void save({ status: "attending", who: next }), TICK_WAIT);
  };

  const comingSaved = saved.status === "attending" && state !== "saving";
  const btn = (on: boolean, strong: boolean): React.CSSProperties => on
    ? strong ? { background: "var(--accent)", color: "var(--surface)", border: "1px solid var(--accent)" } : { background: "var(--ink)", color: "var(--bg)", border: "1px solid var(--ink)" }
    : { border: "1px solid var(--hairline)", color: "var(--ink)" };

  return (
    <div className="mt-6" data-testid="event-reply" aria-label={`Your reply for ${event.name}`} role="group">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" aria-pressed={status === "attending"} onClick={() => choose("attending")}
          className="min-h-[44px] rounded-full px-6 py-2.5 text-sm transition-colors" style={btn(status === "attending", true)}>
          {status === "attending" ? "✓ Attending" : "Attending"}
        </button>
        <button type="button" aria-pressed={status === "declined"} onClick={() => choose("declined")}
          className="min-h-[44px] rounded-full px-6 py-2.5 text-sm transition-colors" style={btn(status === "declined", false)}>
          Can&apos;t make it
        </button>
        <span className="text-xs" aria-live="polite" style={{ color: state === "failed" ? "var(--accent-2)" : "var(--ink-soft)" }} data-testid="reply-state">
          {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "failed" ? error : ""}
        </span>
      </div>
      {state === "failed" && (
        <button type="button" className="mt-2 text-xs underline underline-offset-4" style={{ color: "var(--accent)" }} onClick={() => void save({ status, who })}>
          Try again
        </button>
      )}

      {status === "attending" && members.length > 0 && (
        <fieldset className="mt-5">
          <legend className="kicker" style={{ letterSpacing: "0.18em" }}>Who&apos;s coming · {who.length} of {members.length}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {members.map((m) => {
              const on = who.includes(m.id);
              return (
                <label key={m.id} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm transition-colors"
                  style={on ? { background: "var(--accent)", color: "var(--surface)", border: "1px solid var(--accent)" } : { border: "1px solid var(--hairline)", color: "var(--ink-soft)" }}>
                  <input type="checkbox" checked={on} onChange={() => toggle(m.id)} aria-label={`${m.fullName} is coming to ${event.name}`} className="sr-only" />
                  <span aria-hidden>{on ? "✓" : "+"}</span>
                  <span style={{ overflowWrap: "anywhere" }}>{m.fullName}</span>
                </label>
              );
            })}
          </div>
          {who.length === 0 && <p className="mt-3 text-xs" style={{ color: "var(--accent-2)" }}>Tick who&apos;s coming, or choose Can&apos;t make it.</p>}
        </fieldset>
      )}

      {comingSaved && status === "attending" && (
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm" data-testid="event-calendar">
          <span className="kicker" style={{ letterSpacing: "0.18em" }}>Add to calendar</span>
          <a href={googleCalendarLink({ ...event, durationMinutes: event.durationMinutes, startsAt: new Date(event.startsAtISO) }, couple)}
            target="_blank" rel="noopener noreferrer" className="underline underline-offset-4" style={{ color: "var(--accent)" }}>
            Google Calendar
          </a>
          <a href={`/rsvp/${token}/calendar?event=${event.id}`} download className="underline underline-offset-4" style={{ color: "var(--accent)" }}>
            Phone calendar
          </a>
          {emailedTo && <span className="basis-full text-xs" style={{ color: "var(--ink-soft)" }}>We&apos;ve also emailed a calendar invitation to {emailedTo}.</span>}
        </div>
      )}
    </div>
  );
}
