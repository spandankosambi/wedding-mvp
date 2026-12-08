import { notFound } from "next/navigation";
import { ImageGuard } from "@/components/ImageGuard";
import { sideNamesOf } from "@/lib/site/side-names";
import type { Metadata } from "next";
import { getPublicWedding } from "@/lib/guests/open-rsvp";
import { fixShortMapLinks } from "@/lib/site/maplinks";
import { asFamilySide, getLook, namesFor, withLook, type FamilySide } from "@/lib/site/looks";
import { eventForSide } from "@/lib/site/sides";
import { rsvpWindow } from "@/lib/guests/open-rsvp";
import { Hero } from "./sections/Hero";
import { Marquee } from "./sections/Marquee";
import { ScrollFx } from "./sections/ScrollFx";
import { Story } from "./sections/Story";
import { EventTimeline } from "./sections/EventTimeline";
import { TravelStay } from "./sections/TravelStay";
import { Gallery } from "./sections/Gallery";
import { Closing } from "./sections/Closing";
import { Reveal } from "./sections/Reveal";
import { BRAND } from "@/lib/core/brand";
import { MadeWith } from "@/components/MadeWith";
import { keyOpens } from "@/lib/site/share";
import { PrivateInvitation } from "./PrivateInvitation";
import { ThingsToKnow } from "./sections/ThingsToKnow";
import { MusicPlayer } from "./sections/MusicPlayer";
import { wordingLines } from "@/lib/invitation/content";
import { RsvpCta, type InvitedGuest } from "./sections/RsvpCta";
import { InviteBar } from "./sections/InviteBar";
import { getFamilyByToken } from "@/lib/guests/rsvp";
import { fmtEventDate, fmtEventTime, fmtWeddingDate } from "@/lib/core/format";
import { galleryOf } from "@/lib/site/gallery";
import { stateFor } from "@/lib/rishta/profiles";
import { EventReply } from "./sections/EventReply";
import { ReplyProvider } from "./sections/ReplyStore";
import { OpenReplySheet, ReplySheet } from "./sections/ReplySheet";

export const dynamic = "force-dynamic";

// The wedding-day city: what the couple typed, else where the Pheras happen
function weddingCity(city: string | null, events: { name: string; address: string | null }[]) {
  if (city) return city;
  const main = events.find((e) => e.name === "Pheras") ?? events[events.length - 1];
  return main?.address?.split(",").pop()?.trim();
}

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

/** The household behind ?invite=<token>, if the token is current and belongs
    to this wedding. Anything else just shows the ordinary site. */
async function invitedGuest(weddingId: string, searchParams: SearchParams): Promise<
  (InvitedGuest & {
    token: string; eventIds: Set<string>; showTravel: boolean; side: FamilySide;
    members: { id: string; fullName: string }[];
    replies: Map<string, { status: "attending" | "declined"; guestIds: string[] | null }>;
  }) | null
> {
  const token = (await searchParams).invite;
  if (typeof token !== "string" || token.length < 20 || token.length > 100) return null;
  const data = await getFamilyByToken(token);
  if (!data || data.wedding.id !== weddingId) return null;
  const rishta = (await stateFor(weddingId)).phase;
  return {
    token,
    familyName: data.family.name,
    answered: data.events.some((e) => e.rsvp),
    note: data.events.find((e) => e.rsvp?.note)?.rsvp?.note ?? "",
    rishtaHref: rishta === "open" || rishta === "before" ? `/rsvp/${token}/rishta` : null,
    members: data.members.map((m) => ({ id: m.id, fullName: m.fullName })),
    replies: new Map(data.events.flatMap((e) => (e.rsvp ? [[e.id, { status: e.rsvp.status, guestIds: e.rsvp.guestIds }] as const] : []))),
    eventIds: new Set(data.events.map((e) => e.id)),
    showTravel: data.family.showTravel,
    // a household from before the split ("both") sees the bride's family's look
    side: (data.family.side === "groom" ? "groom" : "bride") as FamilySide,
  };
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const data = await getPublicWedding((await params).slug);
  if (!data) return { title: "Wedding" };
  const { wedding } = data;
  const side = (await invitedGuest(wedding.id, searchParams))?.side ?? asFamilySide((await searchParams).side) ?? "bride";
  const n = namesFor(wedding, side);
  const invited = await invitedGuest(wedding.id, searchParams);
  if (!invited && !keyOpens(await getLook(wedding.id, side), (await searchParams).k)) {
    return { title: `${n.first} weds ${n.second}`, description: "A private wedding invitation.", robots: { index: false, follow: false }, openGraph: { siteName: BRAND, title: n.couple, description: "A private wedding invitation.", type: "website" } };
  }
  return {
    // a personal invitation link is nobody's search result
    // invitations are private: none of them is a search result
    robots: { index: false, follow: false },
    title: `${n.first} weds ${n.second}`,
    description: wedding.heroTagline ?? `Join us on ${fmtWeddingDate(wedding.weddingDate)}`,
    openGraph: {
      siteName: BRAND,
      title: n.couple,
      description: `${fmtWeddingDate(wedding.weddingDate)}${wedding.city ? ` · ${wedding.city}` : ""} — you're invited. Tap to see the celebrations and RSVP.`,
      type: "website",
    },
  };
}

export default async function WeddingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: SearchParams;
}) {
  const data = await getPublicWedding((await params).slug);
  if (!data) notFound();
  const invite = await invitedGuest(data.wedding.id, searchParams);
  // One site, two looks: a guest sees their family's side (from their
  // invitation, or the ?side= of the family's shared link); the plain
  // address shows the bride's.
  const side: FamilySide = invite?.side ?? asFamilySide((await searchParams).side) ?? "bride";
  const look = await getLook(data.wedding.id, side);
  // A family's link carries a code. Without it (or a personal invitation) a
  // visitor learns only who is getting married and when.
  const k = (await searchParams).k;
  if (!invite && !keyOpens(look, k)) return <PrivateInvitation wedding={data.wedding} look={look} side={side} />;
  const shareKey = invite ? null : look.shareKey;
  // short Google Maps links some networks can't open → their full address (once)
  const fixed = await fixShortMapLinks(data.wedding.id, data.events, look.travel, side);
  const wedding = withLook(data.wedding, { ...look, travel: fixed.travel });
  const events = data.events.map((e) => (fixed.eventUrls.has(e.id) ? { ...e, mapUrl: fixed.eventUrls.get(e.id)! } : e));
  // A household's own invitation shows only the events they're invited to
  // (the same list as their RSVP page), and Travel & Stay only if the
  // committee shows it to them. A family's link shows the common events and its own.
  const shown = invite ? events.filter((e) => invite.eventIds.has(e.id)) : events.filter((e) => eventForSide(e.side, side));
  const window = rsvpWindow(wedding);
  // section numbers count only what this wedding actually shows
  const hasTravel = !!(wedding.travel?.stays?.length || wedding.travel?.gettingThere) && (!invite || invite.showTravel);
  let n = 0;
  const no = () => String(++n).padStart(2, "0");
  const storyNo = wedding.story ? no() : "";
  const eventsNo = no();
  const travelNo = hasTravel ? no() : "";
  const gallery = galleryOf(wedding);
  const galleryNo = gallery.enabled ? no() : "";
  const knowNo = wedding.know.length ? no() : "";
  const motion = wedding.decor.motion;

  const site = (
    <main data-theme={wedding.theme} data-motion={motion} className="themed flex-1">
      <ImageGuard />
      {/* arm scroll-fx before below-fold sections paint (no reveal flash);
          ScrollFx then drives the observers after hydration */}
      {motion !== "none" && <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('fx')" }} />}
      {motion !== "none" && <ScrollFx />}
      {wedding.decor.reveal !== "none" && (
        <Reveal kind={wedding.decor.reveal} slug={`${wedding.slug}:${side}`} first={namesFor(wedding, side).first} second={namesFor(wedding, side).second}
          line={`${fmtWeddingDate(wedding.weddingDate)}${weddingCity(wedding.city, events) ? ` · ${weddingCity(wedding.city, events)}` : ""}`} />
      )}
      <Hero wedding={wedding} side={side} city={weddingCity(wedding.city, events)} decor={wedding.decor} />
      <Marquee items={[...shown.map((e) => e.name), fmtWeddingDate(wedding.weddingDate)]} />
      <Story theme={wedding.theme} story={wedding.story} no={storyNo} divider={wedding.decor.divider} />
      <EventTimeline theme={wedding.theme} events={shown} no={eventsNo} icons={wedding.decor.icons} names={sideNamesOf(wedding)}
        lead={invite && shown.length > 1 ? (
          <OpenReplySheet testId="celebrations-open-sheet" className="reveal mb-4 mt-8 min-h-[44px] rounded-full px-6 py-2.5 text-sm underline-offset-4"
            style={{ border: "1px solid var(--accent)", color: "var(--accent)" }}>
            Reply to all {shown.length} at once
          </OpenReplySheet>
        ) : undefined}
        replies={invite ? Object.fromEntries(shown.map((e) => [e.id, (
          <EventReply key={e.id} token={invite.token} couple={namesFor(wedding, side).couple} members={invite.members} initial={invite.replies.get(e.id) ?? null}
            event={{ id: e.id, name: e.name, startsAtISO: e.startsAt.toISOString(), timeZone: e.timeZone, venueName: e.venueName, address: e.address, mapUrl: e.mapUrl, durationMinutes: e.durationMinutes, dressCode: e.dressCode }} />
        )])) : undefined} />
      {hasTravel && <TravelStay travel={wedding.travel} no={travelNo} />}
      {gallery.enabled && <Gallery theme={wedding.theme} no={galleryNo} photos={gallery.photos} />}
      <ThingsToKnow items={wedding.know} no={knowNo} />
      <RsvpCta slug={wedding.slug} side={side} shareKey={shareKey} open={window.open} deadline={wedding.rsvpDeadline} contacts={wedding.contacts} invite={invite} />
      <Closing theme={wedding.theme} closingLine={wedding.closingLine} compliments={wordingLines(wedding.compliments)} divider={wedding.decor.divider} />
      {/* room under the footer so the invitation bar never covers it */}
      <footer className="site-foot hairline-t px-6 py-8 text-center md:py-10" style={invite ? { paddingBottom: "6rem" } : undefined}>
        <p className="kicker">
          <span>{namesFor(wedding, side).couple}</span>
          <span>{fmtWeddingDate(wedding.weddingDate)}</span>
          {wedding.hashtag && <span>#{wedding.hashtag}</span>}
        </p>
        <MadeWith className="mt-5" />
      </footer>
      {wedding.music && <MusicPlayer url={wedding.music.url} name={wedding.music.name} raised={!!invite} />}
      {invite && <InviteBar familyName={invite.familyName} />}
      {invite && <ReplySheet />}
    </main>
  );
  // a household's invitation: its replies shared by the celebrations, the sheet, the note and the bar
  return invite ? (
    <ReplyProvider token={invite.token} familyName={invite.familyName} members={invite.members} note={invite.note}
      initial={Object.fromEntries(invite.replies)}
      events={shown.map((e) => ({
        id: e.id, name: e.name,
        when: `${fmtEventDate(e.startsAt, e.timeZone)} · ${fmtEventTime(e.startsAt, e.timeZone)}`,
        venue: e.venueName,
      }))}>
      {site}
    </ReplyProvider>
  ) : site;
}
