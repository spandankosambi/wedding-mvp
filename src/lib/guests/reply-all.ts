/*
 * Replying to every celebration at once, from the reply sheet on a
 * household's invitation. Pure, so the sheet and the tests share it; the
 * answers still go through submitRsvp and its checks like any other reply.
 */

export type Answer = { status: "attending" | "declined"; who: string[] };
export type Response = { eventId: string; status: "attending" | "declined"; guestIds: string[] };

/** "We'll attend all": every celebration attending. One already attending
    keeps who it had; the rest take the names ticked in the sheet. */
export function attendAll(eventIds: string[], answers: Record<string, Answer | undefined>, who: string[]): Response[] {
  return eventIds.map((eventId) => {
    const a = answers[eventId];
    return { eventId, status: "attending", guestIds: a?.status === "attending" && a.who.length ? a.who : who };
  });
}

/** "Can't make any": every celebration declined. */
export const declineAll = (eventIds: string[]): Response[] => eventIds.map((eventId) => ({ eventId, status: "declined", guestIds: [] }));

/** One celebration from the sheet's list. Attending keeps the names it had, else the sheet's. */
export function answerOne(eventId: string, status: Answer["status"], answers: Record<string, Answer | undefined>, who: string[]): Response {
  const a = answers[eventId];
  return { eventId, status, guestIds: status === "declined" ? [] : a?.status === "attending" && a.who.length ? a.who : who };
}

/** The names changed in the sheet: every celebration they're attending takes them. */
export const renameAttending = (eventIds: string[], answers: Record<string, Answer | undefined>, who: string[]): Response[] =>
  eventIds.filter((id) => answers[id]?.status === "attending").map((eventId) => ({ eventId, status: "attending", guestIds: who }));

/** Attending, can't make it, and not answered yet. */
export function tally(eventIds: string[], answers: Record<string, Answer | undefined>) {
  const attending = eventIds.filter((id) => answers[id]?.status === "attending").length;
  const declined = eventIds.filter((id) => answers[id]?.status === "declined").length;
  return { attending, declined, open: eventIds.length - attending - declined, total: eventIds.length };
}

/** Who the sheet starts with: those coming to the first celebration they're attending, else everyone. */
export function sheetNames(eventIds: string[], answers: Record<string, Answer | undefined>, everyone: string[]): string[] {
  const first = eventIds.map((id) => answers[id]).find((a) => a?.status === "attending" && a.who.length);
  return first ? first.who.filter((id) => everyone.includes(id)) : everyone;
}

export const sameAnswer = (a: Answer | undefined, b: Answer | undefined) =>
  !!a && !!b && a.status === b.status && a.who.length === b.who.length && [...a.who].sort().every((x, i) => x === [...b.who].sort()[i]);
