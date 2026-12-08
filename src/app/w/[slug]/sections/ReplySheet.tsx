"use client";

import { useEffect, useRef, useState } from "react";
import { answerOne, attendAll, declineAll, renameAttending, sheetNames, tally, type Response } from "@/lib/guests/reply-all";
import { replyMessage, useReplies } from "./ReplyStore";
import { ReplyNote } from "./ReplyNote";

/*
 * The reply sheet: every celebration of a household's invitation in one
 * place, opened from the bar at the bottom, the top of The Celebrations or
 * the RSVP section. "We'll attend all" and "Can't make any" answer
 * everything in one tap (one save); each celebration can still be changed
 * on its own. Every tap saves at once, as under each celebration; the
 * names ticked here go to every celebration they're attending. Slides up
 * from the bottom on a phone, a centred card on a laptop.
 */

const NAME_WAIT = 900;

export function ReplySheet() {
  const store = useReplies();
  const [state, setState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<Response[] | null>(null);
  const [emailedTo, setEmailedTo] = useState<string | null>(null);
  const [confirmNone, setConfirmNone] = useState(false);
  const [who, setWho] = useState<string[] | null>(null);
  const latest = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element | null>(null);
  const open = !!store?.open;

  // on open: remember who opened it, hold the page still, start at the top; on close, give focus back
  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const was = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    head.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") store?.setOpen(false); };
    document.addEventListener("keydown", esc);
    return () => {
      document.body.style.overflow = was;
      document.removeEventListener("keydown", esc);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [open, store]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  if (!store || !open) return null;
  const { events, members, answers, familyName, token } = store;
  const ids = events.map((e) => e.id);
  const everyone = members.map((m) => m.id);
  const names = who ?? sheetNames(ids, answers, everyone);
  const t = tally(ids, answers);
  const several = events.length > 1;

  async function save(responses: Response[]) {
    if (!store || !responses.length) return;
    const mine = ++latest.current;
    setState("saving");
    setError(null);
    const res = await store.saveMany(responses);
    if (mine !== latest.current) return; // a newer tap is on its way
    if (res.ok) {
      setState("saved");
      setRetry(null);
      if (res.emailedTo) setEmailedTo(res.emailedTo);
    } else {
      setState("failed");
      setError(replyMessage(res.error));
      setRetry(responses);
    }
  }
  const cancelNames = () => { if (timer.current) clearTimeout(timer.current); };
  const all = () => { cancelNames(); setConfirmNone(false); void save(attendAll(ids, answers, names.length ? names : everyone)); };
  const none = () => {
    cancelNames();
    // already said yes somewhere: ask once before turning it all to no
    if (t.attending > 0 && !confirmNone) { setConfirmNone(true); return; }
    setConfirmNone(false);
    void save(declineAll(ids));
  };
  const one = (eventId: string, status: "attending" | "declined") => {
    cancelNames();
    setConfirmNone(false);
    void save([answerOne(eventId, status, answers, names.length ? names : everyone)]);
  };
  const tick = (id: string) => {
    const next = names.includes(id) ? names.filter((x) => x !== id) : [...names, id];
    setWho(next);
    cancelNames();
    setState("idle");
    if (next.length) timer.current = setTimeout(() => void save(renameAttending(ids, answers, next)), NAME_WAIT);
  };

  const pill = (on: boolean, strong: boolean): React.CSSProperties => on
    ? strong ? { background: "var(--accent)", color: "var(--surface)", border: "1px solid var(--accent)" } : { background: "var(--ink)", color: "var(--bg)", border: "1px solid var(--ink)" }
    : { border: "1px solid var(--hairline)", color: "var(--ink)" };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center md:p-6" data-testid="reply-sheet">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={() => store.setOpen(false)}
        className="absolute inset-0 cursor-default" style={{ background: "rgba(0,0,0,0.45)" }} />
      <div role="dialog" aria-modal="true" aria-labelledby="reply-sheet-title"
        className="relative flex max-h-[90svh] w-full max-w-lg flex-col overflow-clip rounded-t-3xl md:rounded-3xl"
        style={{ background: "var(--surface)", color: "var(--ink)", boxShadow: "0 -10px 40px rgba(0,0,0,0.25)" }}>
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pb-3 pt-5" style={{ borderBottom: "1px solid var(--hairline)" }}>
          <div className="min-w-0">
            <p className="kicker" style={{ letterSpacing: "0.18em" }}>Your reply</p>
            <h2 id="reply-sheet-title" ref={head} tabIndex={-1} className="font-display mt-1 text-2xl tracking-tight outline-none" style={{ overflowWrap: "anywhere" }}>
              {familyName}
            </h2>
            <p className="mt-1 text-xs" style={{ color: "var(--ink-soft)" }} data-testid="reply-tally">
              {t.open === t.total ? `${t.total} celebration${t.total === 1 ? "" : "s"} to reply to`
                : [t.attending && `Attending ${t.attending}`, t.declined && `Can't make it ${t.declined}`, t.open && `${t.open} to reply`].filter(Boolean).join(" · ")}
            </p>
          </div>
          <button type="button" onClick={() => store.setOpen(false)} aria-label="Close your reply"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-lg" style={{ border: "1px solid var(--hairline)" }}>×</button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-4">
          {several && (
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={all} className="min-h-[48px] rounded-full px-4 py-3 text-sm font-medium"
                style={pill(t.attending === t.total, true)} aria-pressed={t.attending === t.total}>
                {t.attending === t.total ? "✓ Attending all" : "We'll attend all"}
              </button>
              <button type="button" onClick={none} className="min-h-[48px] rounded-full px-4 py-3 text-sm"
                style={pill(t.declined === t.total, false)} aria-pressed={t.declined === t.total}>
                Can&apos;t make any
              </button>
            </div>
          )}
          {confirmNone && (
            <div className="mt-3 rounded-2xl p-4 text-sm" role="alert" style={{ border: "1px solid var(--hairline)" }}>
              <p>Change all {t.total} celebrations to Can&apos;t make it? You&apos;re attending {t.attending} now.</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" onClick={none} className="min-h-[40px] rounded-full px-4 text-sm" style={pill(true, false)}>Yes, change all</button>
                <button type="button" onClick={() => setConfirmNone(false)} className="min-h-[40px] rounded-full px-4 text-sm" style={pill(false, false)}>Keep my answers</button>
              </div>
            </div>
          )}
          <p className="mt-3 min-h-[1.25rem] text-xs" aria-live="polite" data-testid="sheet-state" style={{ color: state === "failed" ? "var(--accent-2)" : "var(--ink-soft)" }}>
            {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : state === "failed" ? error : ""}
            {state === "failed" && retry && (
              <button type="button" className="ml-2 underline underline-offset-4" style={{ color: "var(--accent)" }} onClick={() => void save(retry)}>Try again</button>
            )}
          </p>

          <ol className="mt-1">
            {events.map((e, i) => {
              const a = answers[e.id];
              return (
                <li key={e.id} className="py-4" style={i ? { borderTop: "1px solid var(--hairline)" } : undefined} data-testid="sheet-event">
                  <p className="font-display text-xl" style={{ overflowWrap: "anywhere" }}>{e.name}</p>
                  <p className="mt-1 text-xs" style={{ color: "var(--ink-soft)" }}>{e.when}</p>
                  {e.venue && <p className="text-xs" style={{ color: "var(--ink-soft)", overflowWrap: "anywhere" }}>{e.venue}</p>}
                  <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Your reply for ${e.name}`}>
                    <button type="button" aria-pressed={a?.status === "attending"} onClick={() => one(e.id, "attending")}
                      className="min-h-[44px] rounded-full px-5 text-sm" style={pill(a?.status === "attending", true)}>
                      {a?.status === "attending" ? `✓ Attending${members.length > 1 ? ` · ${a.who.length}` : ""}` : "Attending"}
                    </button>
                    <button type="button" aria-pressed={a?.status === "declined"} onClick={() => one(e.id, "declined")}
                      className="min-h-[44px] rounded-full px-5 text-sm" style={pill(a?.status === "declined", false)}>
                      Can&apos;t make it
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          {members.length > 1 && t.attending > 0 && (
            <fieldset className="mt-2 pt-4" style={{ borderTop: "1px solid var(--hairline)" }}>
              <legend className="kicker" style={{ letterSpacing: "0.18em" }}>Who&apos;s coming · {names.length} of {members.length}</legend>
              <div className="mt-3 flex flex-wrap gap-2">
                {members.map((m) => {
                  const on = names.includes(m.id);
                  return (
                    <label key={m.id} className="flex min-h-[40px] cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm"
                      style={on ? { background: "var(--accent)", color: "var(--surface)", border: "1px solid var(--accent)" } : { border: "1px solid var(--hairline)", color: "var(--ink-soft)" }}>
                      <input type="checkbox" checked={on} onChange={() => tick(m.id)} aria-label={`${m.fullName} is coming`} className="sr-only" />
                      <span aria-hidden>{on ? "✓" : "+"}</span>
                      <span style={{ overflowWrap: "anywhere" }}>{m.fullName}</span>
                    </label>
                  );
                })}
              </div>
              <p className="mt-3 text-xs" style={{ color: names.length ? "var(--ink-soft)" : "var(--accent-2)" }}>
                {names.length ? "For every celebration you're attending. Someone coming to only some? Change the names under that celebration on the page."
                  : "Tick who's coming, or choose Can't make it."}
              </p>
            </fieldset>
          )}

          {t.attending > 0 && (
            <div className="mt-5 pt-4" style={{ borderTop: "1px solid var(--hairline)" }} data-testid="sheet-calendar">
              <p className="kicker" style={{ letterSpacing: "0.18em" }}>Add to calendar</p>
              <a href={`/rsvp/${token}/calendar`} download className="mt-3 inline-flex min-h-[44px] items-center rounded-full px-5 text-sm"
                style={{ border: "1px solid var(--accent)", color: "var(--accent)" }}>
                Add {t.attending === 1 ? "it" : t.attending === 2 ? "both" : `all ${t.attending}`} to your calendar
              </a>
              <p className="mt-2 text-xs" style={{ color: "var(--ink-soft)" }}>
                One file with every celebration you&apos;re attending.
                {emailedTo ? ` We've also emailed calendar invitations to ${emailedTo}.` : ""}
              </p>
            </div>
          )}

          <ReplyNote token={token} initial={store.note} className="mt-6 pt-4" />
        </div>

        <div className="shrink-0 px-5 pt-3" style={{ borderTop: "1px solid var(--hairline)", paddingBottom: "max(1rem, env(safe-area-inset-bottom))" }}>
          <button type="button" onClick={() => store.setOpen(false)} className="min-h-[48px] w-full rounded-full text-sm uppercase tracking-[0.18em]"
            style={{ background: "var(--accent)", color: "var(--surface)" }}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}

/** A button anywhere on the invitation that opens the reply sheet. */
export function OpenReplySheet({ className, style, children, testId }: {
  className?: string; style?: React.CSSProperties; children: React.ReactNode; testId?: string;
}) {
  const store = useReplies();
  if (!store) return null;
  return (
    <button type="button" className={className} style={style} onClick={() => store.setOpen(true)} data-testid={testId}>
      {children}
    </button>
  );
}
