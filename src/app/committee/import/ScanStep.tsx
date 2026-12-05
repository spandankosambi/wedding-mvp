"use client";

import { useEffect, useRef, useState } from "react";
import { shrink } from "@/app/couple/site/GalleryUploader";

export type ScanInput = { photos: Blob[]; file: File | null; text: string; remarks: string };

const MAX_PHOTOS = 5; // the server's MAX_SCAN_PHOTOS
const MAX_REMARKS = 500;
const DOC = /\.(pdf|docx|txt|md)$/i;

type Photo = { id: number; blob: Blob; url: string };
let nextId = 1;

/*
 * Scan: photos of a list (several pages at once), a document, or pasted
 * text, plus remarks that tell the reader how to read it. Photos are made
 * smaller on the phone first, so they upload quickly on mobile data.
 */
export function ScanStep({
  pending,
  aiConfigured,
  onSubmit,
  onBack,
}: {
  pending: boolean;
  aiConfigured: boolean;
  onSubmit: (input: ScanInput) => void;
  onBack: () => void;
}) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState("");
  const [remarks, setRemarks] = useState("");
  const [preparing, setPreparing] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);

  // let go of the thumbnails when the step closes
  const shown = useRef<Photo[]>([]);
  shown.current = photos;
  useEffect(() => () => shown.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const addPhotos = async (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (!picked.length) return;
    setProblem(null);
    const room = MAX_PHOTOS - photos.length;
    if (picked.length > room) setProblem(room > 0 ? `Up to ${MAX_PHOTOS} photos at a time, so only the first ${room} were added. Add the rest in a second go.` : `Up to ${MAX_PHOTOS} photos at a time. Read these first, then add the rest in a second go.`);
    const take = picked.slice(0, Math.max(0, room));
    setPreparing(take.length);
    const added: Photo[] = [];
    for (const f of take) {
      try {
        const { blob } = await shrink(f);
        added.push({ id: nextId++, blob, url: URL.createObjectURL(blob) });
      } catch {
        setProblem(`“${f.name}” couldn't be opened as a photo. Take it again with the camera, or choose a JPG or PNG.`);
      }
      setPreparing((n) => n - 1);
    }
    setPhotos((now) => [...now, ...added].slice(0, MAX_PHOTOS));
  };
  const removePhoto = (id: number) => setPhotos((now) => {
    now.filter((p) => p.id === id).forEach((p) => URL.revokeObjectURL(p.url));
    return now.filter((p) => p.id !== id);
  });
  const pickDoc = (f: File | null) => {
    setProblem(null);
    if (f && !DOC.test(f.name)) { setProblem("Choose a PDF, Word (.docx) or text file here. Photos go in “Add photos” above."); return; }
    setFile(f);
  };

  const nothing = !photos.length && !file && !text.trim();
  const busy = pending || preparing > 0;

  return (
    <div className="portal-panel p-6 md:p-8">
      <p className="portal-eyebrow">Scan</p>
      <h2 className="mt-2 text-xl font-semibold tracking-tight">Photos of the list, a document, or a pasted message</h2>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-neutral-500">
        We read it into households; you check every line before anything is saved. Households already on the list are recognised, not added twice.
      </p>

      {/* photos */}
      <section className="mt-6" aria-label="Photos">
        <h3 className="text-sm font-medium text-stone-800">Photos of a handwritten or printed list</h3>
        {aiConfigured ? (
          <>
            <p className="mt-1 text-xs text-neutral-500">Up to {MAX_PHOTOS} pages at a time, in order. Take each page straight-on, in good light.</p>
            {photos.length > 0 && (
              <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5" data-testid="scan-photos">
                {photos.map((p, i) => (
                  <li key={p.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`Page ${i + 1}`} className="aspect-[3/4] w-full rounded-lg border border-neutral-200 object-cover" />
                    <span className="absolute bottom-1 left-1 rounded bg-white/90 px-1.5 text-xs font-medium text-stone-800">Page {i + 1}</span>
                    <button
                      type="button"
                      onClick={() => removePhoto(p.id)}
                      disabled={pending}
                      aria-label={`Remove page ${i + 1}`}
                      className="absolute right-1 top-1 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-base text-stone-800 shadow-sm"
                    >×</button>
                  </li>
                ))}
              </ul>
            )}
            {photos.length < MAX_PHOTOS && (
              <label className={`mt-3 flex min-h-[52px] cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed px-4 py-4 text-sm font-medium text-stone-800 ${busy ? "border-neutral-200 opacity-60" : "border-neutral-300 hover:border-neutral-500"}`}>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }}
                  data-testid="scan-photo-input"
                />
                {preparing > 0 ? "Preparing photos…" : photos.length ? "Add another page" : "Add photos"}
              </label>
            )}
          </>
        ) : (
          <p className="mt-2 rounded-xl border border-neutral-200 bg-neutral-50 px-4 py-3 text-sm text-neutral-600">
            Reading photos isn&apos;t switched on yet. Paste the names below, or upload a Word, PDF or text file.
          </p>
        )}
      </section>

      {/* document */}
      <section className="mt-6" aria-label="Document">
        <h3 className="text-sm font-medium text-stone-800">Or a PDF, Word or text file</h3>
        <label className="mt-2 flex min-h-[48px] cursor-pointer items-center justify-between gap-3 rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm hover:border-neutral-500">
          <input type="file" accept=".pdf,.docx,.txt,application/pdf" className="sr-only" disabled={busy} onChange={(e) => { pickDoc(e.target.files?.[0] ?? null); e.target.value = ""; }} data-testid="scan-file-input" />
          <span className="min-w-0 truncate text-stone-800">{file ? file.name : "Choose a file"}</span>
          {file ? (
            <button type="button" className="portal-link shrink-0 text-xs" onClick={(e) => { e.preventDefault(); setFile(null); }}>Remove</button>
          ) : (
            <span className="hidden shrink-0 text-xs text-neutral-500 sm:inline">PDF, DOCX, TXT · up to 6 MB</span>
          )}
        </label>
      </section>

      {/* paste */}
      <label className="mt-6 block">
        <span className="text-sm font-medium text-stone-800">Or paste the list</span>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          placeholder={"Ladki wale\n1. Sharma family - 4\n2. Rajesh Mehta, Kavita Mehta & 2 kids\nMama ji + 3 (reception only)"}
          className="portal-input mt-1 font-mono text-xs leading-relaxed"
          data-testid="scan-text"
        />
      </label>

      {/* remarks */}
      <label className="mt-6 block">
        <span className="text-sm font-medium text-stone-800">Anything we should know about this list?</span>
        <span className="ml-1 text-xs text-neutral-500">optional</span>
        <textarea
          value={remarks}
          onChange={(e) => setRemarks(e.target.value.slice(0, MAX_REMARKS))}
          rows={4}
          maxLength={MAX_REMARKS}
          placeholder={"All of these are groom side.\nR means reception only.\nNumbers are how many people in the family."}
          className="portal-input mt-1 text-sm leading-relaxed"
          data-testid="scan-remarks"
        />
        <span className="mt-1 block text-xs text-neutral-500">
          {aiConfigured ? "We follow these while reading." : "Used when photo reading is switched on; the built-in reader goes line by line."}
        </span>
      </label>

      {problem && <p className="mt-4 rounded-xl border border-amber-100 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="alert">{problem}</p>}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={onBack} className="portal-button-secondary">← Back</button>
        <button
          type="button"
          disabled={busy || nothing}
          onClick={() => onSubmit({ photos: photos.map((p) => p.blob), file, text, remarks })}
          className="portal-button disabled:opacity-40"
        >
          {pending ? (photos.length ? `Reading ${photos.length > 1 ? `${photos.length} pages` : "the photo"}… (up to a minute)` : "Reading…") : "Read the list"}
        </button>
      </div>
    </div>
  );
}
