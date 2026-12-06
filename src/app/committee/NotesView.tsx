import type { GuestNote } from "@/lib/guests/notes";

/** "6 Dec, 11:08 pm", in India time */
const when = (d: Date) =>
  d.toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/**
 * What households wrote to the family with their RSVP, newest first, with
 * their answers beside it and a way to get back to them.
 */
export function NotesView({ notes, familiesHref }: { notes: GuestNote[]; familiesHref: string }) {
  if (!notes.length) {
    return (
      <section className="portal-panel p-8 text-center" aria-label="Notes from guests">
        <h2 className="font-semibold">No notes yet</h2>
        <p className="mx-auto mt-2 max-w-md text-sm text-neutral-500">
          When a household writes to you with their RSVP (someone missing from the list, food, arrival times), it shows here, newest first.
        </p>
      </section>
    );
  }
  return (
    <section aria-label="Notes from guests">
      <p className="mb-4 text-sm text-neutral-500">
        {notes.length} household{notes.length === 1 ? "" : "s"} wrote to you, newest first. To change who&apos;s coming, use the <a href={familiesHref} className="portal-link">Families</a> list.
      </p>
      <ol className="grid gap-3" data-testid="guest-notes">
        {notes.map((n) => (
          <li key={n.familyId} className="portal-panel p-5" aria-label={n.name}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="min-w-0 font-semibold break-words">
                {n.name}
                {n.relation && <span className="ml-2 text-sm font-normal text-neutral-500">{n.relation}</span>}
              </h3>
              <time className="text-xs text-neutral-500" dateTime={n.at.toISOString()}>{when(n.at)}</time>
            </div>
            {n.notes.map((t, i) => (
              <blockquote key={i} className="mt-3 border-l-2 border-amber-300 pl-3 text-[15px] leading-relaxed text-stone-800 whitespace-pre-line" style={{ overflowWrap: "anywhere" }}>
                {t}
              </blockquote>
            ))}
            {n.answers.length > 0 && (
              <p className="mt-3 text-xs text-neutral-500">
                {n.answers.map((a) => `${a.event}: ${a.status === "attending" ? `${a.headcount} coming` : "can't make it"}`).join(" · ")}
              </p>
            )}
            {(n.phone || n.email) && (
              <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                {n.phone && <a href={`tel:${n.phone.replace(/[^\d+]/g, "")}`} className="portal-link">Call {n.phone}</a>}
                {n.email && <a href={`mailto:${n.email}`} className="portal-link break-all">Email {n.email}</a>}
              </p>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
