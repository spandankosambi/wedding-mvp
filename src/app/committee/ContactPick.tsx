"use client";

import { useState, useSyncExternalStore } from "react";
import { fromPickedContact, type PickedContact, type PickedGuest } from "@/lib/guests/contact-pick";

/* "Pick from contacts" beside a guest's phone number: opens the phone's own
   contact list where the browser allows it (Chrome and Samsung Internet on
   Android). The person taps one contact; only that contact's name, number
   and email reach the page, and only for that tap. Elsewhere the button
   isn't shown, and iPhones get a hint for Safari's own AutoFill instead. */

type ContactsManager = {
  select: (props: string[], opts?: { multiple?: boolean }) => Promise<PickedContact[]>;
  getProperties?: () => Promise<string[]>;
};
const contacts = () => (typeof navigator !== "undefined" ? (navigator as unknown as { contacts?: ContactsManager }).contacts : undefined);
const never = () => () => {};

/** Can this browser open the phone's contact list? (The server and first paint say no.) */
export function useContactPicker() {
  return useSyncExternalStore(never, () => !!contacts() && "ContactsManager" in window, () => false);
}

/** An iPhone or iPad, where Safari can fill a guest from Contacts with AutoFill. */
export function useIsApplePhone() {
  return useSyncExternalStore(never, () => /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1), () => false);
}

export function ContactPickButton({ guest, onPick }: { guest: string; onPick: (g: PickedGuest) => void }) {
  const [error, setError] = useState<string | null>(null);
  async function pick() {
    setError(null);
    const c = contacts();
    if (!c) return;
    try {
      const wanted = ["name", "tel", "email"];
      const offered = c.getProperties ? await c.getProperties() : wanted;
      const [chosen] = await c.select(wanted.filter((p) => offered.includes(p)), { multiple: false });
      if (!chosen) return; // closed without choosing
      const g = fromPickedContact(chosen);
      if (!g.phone) { setError("That contact has no phone number saved. Type it in instead."); return; }
      onPick(g);
    } catch {
      setError("Couldn't open your contacts. Type the number in instead.");
    }
  }
  return (
    <>
      <button type="button" onClick={pick} className="contact-pick" aria-label={`Pick ${guest} from your phone's contacts`} title="Pick from your phone's contacts">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="5" y="3" width="14" height="18" rx="2" />
          <circle cx="12" cy="10" r="2.6" />
          <path d="M8.5 16.5c.6-1.7 2-2.6 3.5-2.6s2.9.9 3.5 2.6" />
          <path d="M3 8h2M3 12h2M3 16h2" />
        </svg>
        Contacts
      </button>
      {error && <span className="w-full text-xs" role="alert" style={{ color: "#b91c1c" }}>{error}</span>}
    </>
  );
}
