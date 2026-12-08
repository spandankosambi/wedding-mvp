"use client";

import { useRef, useState } from "react";

/* The other half of the product, and the half a couple never sees: how a
   family replies on its own invitation. Real controls, no account, no save,
   and the same steps as the real thing: answer all at once or each
   celebration on its own, the family's names already ticked, every tap saved,
   then every yes into the calendar in one go. */

const RITES = [
  { name: "Mehendi", when: "Wed, 18 Nov · 4:00 pm" },
  { name: "Sangeet", when: "Thu, 19 Nov · 7:00 pm" },
  { name: "Pheras", when: "Fri, 20 Nov · 10:00 am" },
] as const;
type Rite = (typeof RITES)[number]["name"];
type Answer = "yes" | "no" | null;
const FAMILY = ["Raj", "Meena", "Dadi"];
const EMPTY: Record<Rite, Answer> = { Mehendi: null, Sangeet: null, Pheras: null };

export function RsvpDemo() {
  const [answers, setAnswers] = useState<Record<Rite, Answer>>(EMPTY);
  const [who, setWho] = useState<Record<Rite, string[]>>({ Mehendi: FAMILY, Sangeet: FAMILY, Pheras: FAMILY });
  const [saved, setSaved] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // the real one saves on every tap: show the same small "Saved"
  const flash = () => {
    setSaved(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaved(false), 1400);
  };
  const answer = (r: Rite, a: Answer) => { setAnswers((x) => ({ ...x, [r]: a })); flash(); };
  const all = (a: Answer) => { setAnswers({ Mehendi: a, Sangeet: a, Pheras: a }); flash(); };
  const tick = (r: Rite, name: string) => {
    setWho((w) => ({ ...w, [r]: w[r].includes(name) ? w[r].filter((n) => n !== name) : [...w[r], name] }));
    flash();
  };

  const answered = RITES.filter((r) => answers[r.name] !== null).length;
  const coming = RITES.filter((r) => answers[r.name] === "yes").length;
  const allYes = coming === RITES.length;
  const allNo = RITES.every((r) => answers[r.name] === "no");

  return (
    <div className="card-mount p-6 md:p-9" data-testid="rsvp-demo">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="kicker">Dear Kapoor family</p>
        <p className="text-xs tabular-nums" style={{ color: "var(--ink-soft)" }} aria-live="polite">
          {saved ? "Saved" : `${answered} of ${RITES.length} answered`}
        </p>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <button type="button" className="demo-choice" data-kind="yes" aria-pressed={allYes} onClick={() => all("yes")}>
          {allYes ? "✓ Attending all" : "We'll attend all"}
        </button>
        <button type="button" className="demo-choice" data-kind="no" aria-pressed={allNo} onClick={() => all("no")}>
          Can&apos;t make any
        </button>
      </div>

      <ul className="mt-4">
        {RITES.map(({ name: r, when }) => (
          <li key={r} className="py-4" style={{ borderTop: "1px solid var(--hairline)" }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="font-display text-2xl">{r}</span>
                <span className="block text-xs" style={{ color: "var(--ink-soft)" }}>{when}</span>
              </div>
              <div className="flex items-center gap-2" role="group" aria-label={`Reply for ${r}`}>
                <button type="button" className="demo-choice" data-kind="yes" aria-pressed={answers[r] === "yes"} onClick={() => answer(r, "yes")}>
                  Attending
                </button>
                <button type="button" className="demo-choice" data-kind="no" aria-pressed={answers[r] === "no"} onClick={() => answer(r, "no")}>
                  Can&apos;t make it
                </button>
              </div>
            </div>

            {answers[r] === "yes" && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="mr-1 text-xs" style={{ color: "var(--ink-soft)" }}>Who&apos;s coming</span>
                {FAMILY.map((n) => {
                  const on = who[r].includes(n);
                  return (
                    <button key={n} type="button" aria-pressed={on} onClick={() => tick(r, n)} className="rounded-full px-3 py-1 text-xs"
                      style={on ? { background: "var(--accent)", color: "var(--surface)", border: "1px solid var(--accent)" } : { border: "1px solid var(--hairline)", color: "var(--ink-soft)" }}>
                      {on ? "✓ " : "+ "}{n}
                    </button>
                  );
                })}
              </div>
            )}
          </li>
        ))}
      </ul>

      {coming > 0 && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm" style={{ border: "1px solid var(--hairline)" }} data-testid="demo-calendar">
          <span>Add {coming === 1 ? "it" : coming === 2 ? "both" : `all ${coming}`} to your calendar</span>
          <span className="text-xs" style={{ color: "var(--accent)" }}>One tap ✓</span>
        </div>
      )}
      <p className="mt-4 text-center text-xs" style={{ color: "var(--ink-soft)" }}>
        A demo: nothing is saved. Your guests see this on their own invitation.
      </p>
    </div>
  );
}
