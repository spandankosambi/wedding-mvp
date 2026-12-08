"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { BRAND } from "@/lib/core/brand";
import { BrandLogo } from "@/components/BrandLogo";

const LINKS = [
  { href: "#looks", label: "Six looks" },
  { href: "#guests", label: "For guests" },
  { href: "#list", label: "Guest list" },
  { href: "#roadmap", label: "Roadmap" },
];

export function SiteHeader() {
  const [stuck, setStuck] = useState(false);
  const bar = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    // The progress line is written straight to a CSS variable rather than
    // through React state: this runs on every scroll frame, and re-rendering
    // the header that often would be the most expensive thing on the page.
    const onScroll = () => {
      setStuck(window.scrollY > 24);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, window.scrollY / max) : 0;
      bar.current?.style.setProperty("--p", String(p));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  return (
    <header className="nav" data-stuck={stuck}>
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:gap-4 sm:px-6 sm:py-4">
        <Link href="/" className="inline-flex items-center" style={{ color: "var(--ink)" }} aria-label={`${BRAND} home`}>
          <BrandLogo height={34} label={BRAND} />
        </Link>

        <nav aria-label="Sections" className="hidden items-center gap-8 md:flex">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} className="nav-link">{l.label}</a>
          ))}
        </nav>

        {/* Sign in on every screen, phones included; on a phone the button says less to make room */}
        <div className="flex shrink-0 items-center gap-4 sm:gap-5">
          <Link href="/signin" className="nav-link nav-signin">Sign in</Link>
          <Link href="/start" className="cta cta-nav" aria-label="Create your site">
            <span className="sm:hidden" aria-hidden>Create site</span>
            <span className="hidden sm:inline" aria-hidden>Create your site</span>
          </Link>
        </div>
      </div>
      <span ref={bar} className="scroll-progress w-full" aria-hidden />
    </header>
  );
}
