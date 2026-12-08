/*
 * A contact chosen from the phone's own contact list ("Pick from contacts",
 * Android's contact picker): what goes into a guest's row. Pure, so the
 * form and the tests share it; the site only ever sees the one contact
 * that was tapped.
 */

export type PickedContact = { name?: string[]; tel?: string[]; email?: string[] };
export type PickedGuest = { name: string; phone: string; email: string };

const digits = (s: string) => s.replace(/\D/g, "");
/** an Indian mobile: 10 digits from 6–9, once +91 or a leading 0 is taken off */
const isMobile = (s: string) => {
  let d = digits(s);
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d.length === 10 && /^[6-9]/.test(d);
};

/** The name, the best number (a mobile first, since invites go on WhatsApp) and an email. */
export function fromPickedContact(c: PickedContact | undefined): PickedGuest {
  const tidy = (s: string | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
  const tels = (c?.tel ?? []).map(tidy).filter((t) => digits(t).length >= 8);
  return {
    name: tidy(c?.name?.find((n) => n.trim())).slice(0, 120),
    phone: (tels.find(isMobile) ?? tels[0] ?? "").slice(0, 30),
    email: tidy(c?.email?.find((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim()))).toLowerCase().slice(0, 254),
  };
}
