import type { Metadata } from "next";
import { MadeWith } from "@/components/MadeWith";
import { redirect } from "next/navigation";
import { getFamilyByToken } from "@/lib/guests/rsvp";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "RSVP", robots: { index: false, follow: false } };

export default async function RsvpPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const data = await getFamilyByToken(token);

  if (!data) {
    return (
      <main
        data-theme="ivory-editorial"
        className="themed flex min-h-svh flex-col items-center justify-center px-6 text-center"
      >
        <p className="kicker">RSVP</p>
        <h1 className="font-display mt-6 max-w-xl text-4xl tracking-tight md:text-5xl">
          This link has wandered off the guest list.
        </h1>
        <p className="mt-6 max-w-md text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
          It may have expired or been replaced with a fresh one. Ask the family to
          resend your invitation — the newest email always carries a working link.
        </p>
        <MadeWith className="mt-14" />
      </main>
    );
  }

  // replies are made on the wedding site now, under each celebration;
  // links in emails and on printed cards land there
  redirect(`/w/${data.wedding.slug}?invite=${encodeURIComponent(token)}#celebrations`);
}
