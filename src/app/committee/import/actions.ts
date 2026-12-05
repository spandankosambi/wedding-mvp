"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { events } from "@/db/schema";
import { aiConfigured } from "@/lib/core/ai";
import { parseWorkbook, defaultSheetIndex, ImportError, MAX_COLS, MAX_ROWS, type Sheet } from "@/lib/import/spreadsheet";
import { profileColumns, type ColumnProfile } from "@/lib/import/profile";
import { heuristicMapping } from "@/lib/import/heuristic";
import { aiMapping } from "@/lib/import/ai";
import { buildQuestions, type EventRef, type Mapping, type Proposal } from "@/lib/import/mapping";
import { buildRows, type BuildStats, type ImportRow } from "@/lib/import/normalize";
import { commitImport, findExistingFamilies, type CommitResult } from "@/lib/import/commit";
import { matchExisting, type ExistingFamily } from "@/lib/import/match";
import { aiExtractHouseholds, extractTextFromFile, householdsToRows, parseGuestText, MAX_REMARKS, MAX_SCAN_PHOTOS, type ScanHousehold } from "@/lib/import/scan";
import { stripPhotoMetadata } from "@/lib/core/photo-meta";
import { rateLimit } from "@/lib/auth/ratelimit";
import { guestListScope } from "@/lib/auth/authz";
import { eventForSide } from "@/lib/site/sides";
import type { FamilySide } from "@/lib/site/looks";

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const MAX_SCAN_BYTES = 6 * 1024 * 1024;
const MAX_PHOTOS_BYTES = 7 * 1024 * 1024; // under the 8 MB request limit
const PHOTOS_PER_DAY = 40;
const PHOTOS_OFF = "Reading photos isn't switched on yet. Paste the names as text, or upload a Word, PDF or text file.";
const MAX_PASTED_CHARS = 50_000;

/** Flag rows that look like households already on the list. Returns how many. */
function applyMatches(rows: ImportRow[], existing: ExistingFamily[]): number {
  let n = 0;
  for (const r of rows) {
    r.issues = r.issues.filter((i) => i !== "exists");
    delete r.match;
    const m = matchExisting(r, existing);
    if (m) { r.issues.push("exists"); r.match = m; n++; }
  }
  return n;
}

/* Same rule as the rest of /committee (see guestListScope). Someone who works
   one family's side imports onto that side only: they're offered its events and
   the common ones, and rows are compared only with its households, so the other
   side's list is never shown, matched or changed. The side comes from their
   access, never from the browser. */
const scoped = guestListScope;
async function scope(requested: string): Promise<{ weddingId: string; side?: FamilySide } | null> {
  const s = await scoped(requested);
  if (!s) return null;
  return { weddingId: s.weddingId, side: s.access.side === "both" ? undefined : s.access.side };
}

async function weddingEvents(weddingId: string, side?: FamilySide): Promise<EventRef[]> {
  const rows = await db.select({ id: events.id, name: events.name, sortOrder: events.sortOrder, side: events.side })
    .from(events).where(eq(events.weddingId, weddingId)).orderBy(events.sortOrder);
  return rows.filter((e) => !side || eventForSide(e.side, side)).map(({ id, name, sortOrder }) => ({ id, name, sortOrder }));
}

export type Analysis = {
  fileName: string;
  sheets: { name: string; rowCount: number }[];
  sheetIndex: number;
  sheet: Sheet;
  profiles: ColumnProfile[];
  proposal: Proposal;
  aiConfigured: boolean;
};

export async function analyzeUploadAction(formData: FormData): Promise<{ ok: true; analysis: Analysis } | { ok: false; error: string }> {
  const weddingIdRaw = String(formData.get("weddingId") ?? "");
  if (!z.string().uuid().safeParse(weddingIdRaw).success) return { ok: false, error: "invalid input" };
  const sc = await scope(weddingIdRaw);
  if (!sc) return { ok: false, error: "forbidden" };

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Choose a spreadsheet first." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, error: "That file is over 4 MB. Export just the guest sheet and try again." };

  let sheets: Sheet[];
  try {
    sheets = parseWorkbook(await file.arrayBuffer(), file.name);
  } catch (e) {
    return { ok: false, error: e instanceof ImportError ? e.message : "Could not read that file." };
  }
  const requestedRaw = formData.get("sheetIndex");
  const requestedIndex = requestedRaw === null || requestedRaw === "" ? NaN : Number(requestedRaw);
  const sheetIndex = Number.isInteger(requestedIndex) && requestedIndex >= 0 && requestedIndex < sheets.length
    ? requestedIndex : defaultSheetIndex(sheets);
  const sheet = sheets[sheetIndex];

  const evs = await weddingEvents(sc.weddingId, sc.side);
  const profiles = profileColumns(sheet);
  const base = heuristicMapping(profiles, evs);
  let mapping: Mapping = base;
  let notes: string[] = [];
  let engine: Proposal["engine"] = "heuristic";
  if (aiConfigured()) {
    const ai = await aiMapping(profiles, evs, base);
    if (ai) { mapping = ai.mapping; notes = ai.notes; engine = "ai"; }
  }
  const missingEmail = buildRows(sheet, mapping, {}, evs).rows.filter((r) => r.issues.includes("missing_email")).length;
  const questions = buildQuestions(mapping, profiles, evs, missingEmail);

  return {
    ok: true,
    analysis: {
      fileName: file.name,
      sheets: sheets.map((s) => ({ name: s.name, rowCount: s.rows.length })),
      sheetIndex,
      sheet,
      profiles,
      proposal: { mapping, questions, notes, engine },
      aiConfigured: aiConfigured(),
    },
  };
}

const sheetSchema = z.object({
  name: z.string().max(200),
  headerRow: z.number().int().min(0),
  headers: z.array(z.string().max(200)).max(MAX_COLS),
  rows: z.array(z.array(z.string().max(2000)).max(MAX_COLS)).max(MAX_ROWS),
});

const fieldIndex = z.number().int().min(0).max(MAX_COLS - 1).nullable();
const mappingSchema = z.object({
  granularity: z.enum(["family", "guest"]),
  fields: z.object({
    familyName: fieldIndex, guestName: fieldIndex, side: fieldIndex, relation: fieldIndex,
    email: fieldIndex, ageGroup: fieldIndex, headcount: fieldIndex, eventsList: fieldIndex,
  }),
  eventColumns: z.record(z.string().uuid(), fieldIndex),
  confidence: z.record(z.string(), z.number()).optional().default({}),
});

const answersSchema = z.record(z.string().max(40), z.union([z.string().max(200), z.array(z.string().max(200)).max(100)]));

const previewSchema = z.object({
  weddingId: z.string().uuid(),
  sheet: sheetSchema,
  mapping: mappingSchema,
  answers: answersSchema,
});

export async function previewRowsAction(input: unknown): Promise<
  { ok: true; rows: ImportRow[]; stats: BuildStats; existsCount: number } | { ok: false; error: string }
> {
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid input" };
  const sc = await scope(parsed.data.weddingId);
  if (!sc) return { ok: false, error: "forbidden" };

  const evs = await weddingEvents(sc.weddingId, sc.side);
  const { rows, stats } = buildRows(parsed.data.sheet, parsed.data.mapping as Mapping, parsed.data.answers, evs);
  const existsCount = applyMatches(rows, await findExistingFamilies(sc.weddingId, sc.side));
  return { ok: true, rows, stats: { ...stats, withIssues: rows.filter((r) => r.issues.length).length }, existsCount };
}

const rowSchema = z.object({
  key: z.string().max(40),
  name: z.string().max(120),
  side: z.enum(["bride", "groom", "both"]),
  relation: z.string().max(120),
  email: z.union([z.literal(""), z.string().email().max(254)]),
  members: z.array(z.object({ fullName: z.string().max(120), ageGroup: z.enum(["adult", "child"]) })).max(50),
  eventIds: z.array(z.string().uuid()).max(50),
  issues: z.array(z.string()).optional().default([]),
  sourceRows: z.array(z.number()).optional().default([]),
  match: z.object({ id: z.string(), reason: z.enum(["email", "name", "members"]) }).optional(),
});

const checkSchema = z.object({
  weddingId: z.string().uuid(),
  rows: z.array(rowSchema).min(1).max(MAX_ROWS),
});

/** Typed-in or edited rows: compare with the list before writing anything. */
export async function checkRowsAction(input: unknown): Promise<{ ok: true; rows: ImportRow[]; existsCount: number } | { ok: false; error: string }> {
  const parsed = checkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid input" };
  const sc = await scope(parsed.data.weddingId);
  if (!sc) return { ok: false, error: "forbidden" };
  const rows = parsed.data.rows as ImportRow[];
  const existsCount = applyMatches(rows, await findExistingFamilies(sc.weddingId, sc.side));
  return { ok: true, rows, existsCount };
}

type ScanEngine = "heuristic" | "ai" | "vision";

/**
 * A photo, a document, or pasted text → households. Images need the AI key (vision);
 * text goes through the built-in rules and, when a key is set, the model.
 */
export async function extractDocumentAction(formData: FormData): Promise<
  { ok: true; rows: ImportRow[]; existsCount: number; engine: ScanEngine; notes: string[]; textPreview: string | null } | { ok: false; error: string }
> {
  const weddingIdRaw = String(formData.get("weddingId") ?? "");
  if (!z.string().uuid().safeParse(weddingIdRaw).success) return { ok: false, error: "invalid input" };
  const sc = await scope(weddingIdRaw);
  if (!sc) return { ok: false, error: "forbidden" };

  const file = formData.get("file");
  const hasFile = file instanceof File && file.size > 0;
  const pasted = String(formData.get("text") ?? "").trim().slice(0, MAX_PASTED_CHARS);
  const remarks = String(formData.get("remarks") ?? "").trim().slice(0, MAX_REMARKS);
  const photos = formData.getAll("photo").filter((p): p is File => p instanceof File && p.size > 0);
  if (!hasFile && !pasted && !photos.length) return { ok: false, error: "Add a photo, a document, or some text first." };
  if (hasFile && file.size > MAX_SCAN_BYTES) return { ok: false, error: "That file is over 6 MB. A phone screenshot or a smaller export works." };
  if (photos.length > MAX_SCAN_PHOTOS) return { ok: false, error: `Up to ${MAX_SCAN_PHOTOS} photos at a time. Add the rest in a second go.` };
  if (photos.reduce((n, p) => n + p.size, 0) > MAX_PHOTOS_BYTES) return { ok: false, error: "Those photos are too large together. Try fewer at a time." };

  const evs = await weddingEvents(sc.weddingId, sc.side);
  let text = pasted;
  const images: string[] = [];
  if (photos.length) {
    if (!aiConfigured()) return { ok: false, error: PHOTOS_OFF };
    for (const [i, p] of photos.entries()) {
      // only real photos go on, with location and other hidden details removed
      const clean = stripPhotoMetadata(new Uint8Array(await p.arrayBuffer()));
      if (!clean) return { ok: false, error: `Photo ${i + 1} isn't a JPG, PNG or WebP picture. Take it again with the camera, or choose another.` };
      images.push(`data:image/${clean.kind};base64,${Buffer.from(clean.bytes).toString("base64")}`);
    }
  }
  if (hasFile) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      const ex = await extractTextFromFile(bytes, file.name);
      if (ex.kind === "image") {
        if (!aiConfigured()) return { ok: false, error: PHOTOS_OFF };
        const clean = stripPhotoMetadata(bytes);
        if (!clean) return { ok: false, error: "That photo couldn't be read. Take it again with the camera, or choose another." };
        images.push(`data:image/${clean.kind};base64,${Buffer.from(clean.bytes).toString("base64")}`);
      } else {
        text = [ex.text, pasted].filter(Boolean).join("\n");
      }
    } catch (e) {
      return { ok: false, error: e instanceof ImportError ? e.message : "Could not read that file." };
    }
  }

  let households: ScanHousehold[] = [];
  let notes: string[] = [];
  let engine: ScanEngine = "heuristic";
  let textPreview: string | null = null;
  if (images.length) {
    if (images.length > MAX_SCAN_PHOTOS) return { ok: false, error: `Up to ${MAX_SCAN_PHOTOS} photos at a time. Add the rest in a second go.` };
    // each page costs a little; a day's allowance per wedding keeps the bill small
    for (let i = 0; i < images.length; i++) {
      if (!(await rateLimit(`scan-photo:${sc.weddingId}`, { max: PHOTOS_PER_DAY, windowMs: 86_400_000 }))) {
        return { ok: false, error: `That's the limit of ${PHOTOS_PER_DAY} photos a day for this wedding. Paste the rest as text, or try again tomorrow.` };
      }
    }
    const ai = await aiExtractHouseholds({ images, remarks, text: pasted || undefined }, evs);
    if (!ai) return { ok: false, error: images.length > 1 ? "We couldn't read those photos just now. Try again in a minute, or retake them straight-on in good light." : "We couldn't read that photo just now. Try again in a minute, or retake it straight-on in good light." };
    households = ai.households; notes = ai.notes; engine = "vision";
  } else {
    textPreview = text.slice(0, 4000);
    households = parseGuestText(text);
    if (aiConfigured()) {
      const ai = await aiExtractHouseholds({ text, remarks }, evs);
      if (ai && ai.households.length) { households = ai.households; notes = ai.notes; engine = "ai"; }
    }
  }
  if (!households.length) return { ok: false, error: "We couldn't find any households in that. One household per line works best — “Sharma family - 4”, “Rajesh Mehta, Kavita Mehta”." };

  const rows = householdsToRows(households, evs);
  const existsCount = applyMatches(rows, await findExistingFamilies(sc.weddingId, sc.side));
  return { ok: true, rows, existsCount, engine, notes, textPreview };
}

const commitSchema = z.object({
  weddingId: z.string().uuid(),
  onExisting: z.enum(["skip", "update", "merge"]),
  rows: z.array(rowSchema).min(1).max(MAX_ROWS),
});

export async function commitRowsAction(input: unknown): Promise<{ ok: true; result: CommitResult } | { ok: false; error: string }> {
  const parsed = commitSchema.safeParse(input);
  if (!parsed.success) {
    const bad = parsed.error.issues.find((i) => i.path.includes("email"));
    return { ok: false, error: bad ? "One of the emails isn't valid — fix it or clear it." : "invalid input" };
  }
  const sc = await scope(parsed.data.weddingId);
  if (!sc) return { ok: false, error: "forbidden" };
  // matches are worked out again on the server, within the importer's side; any sent are ignored
  const result = await commitImport(sc.weddingId, parsed.data.rows as ImportRow[], { onExisting: parsed.data.onExisting, side: sc.side });
  revalidatePath("/committee");
  return { ok: true, result };
}
