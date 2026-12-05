import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from "vitest";
import { db, migrateDb } from "@/db/client";
import { weddings, events } from "@/db/schema";

/* Reading several photos of a list, with remarks, through the real action:
   one request with every page, hidden photo data removed, and the refusals. */

let signedIn: Record<string, unknown> | null = null;
vi.mock("@/auth", () => ({ auth: async () => (signedIn ? { user: signedIn } : null) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw { to }; } }));
const { extractDocumentAction } = await import("@/app/committee/import/actions");

const b = (...xs: (number | string)[]) => new Uint8Array(xs.flatMap((x) => (typeof x === "string" ? [...x].map((c) => c.charCodeAt(0)) : [x])));
/** a tiny JPEG with a location tag in it */
const jpeg = (tag: string) => new Uint8Array([0xff, 0xd8, ...b(0xff, 0xe1, 0x00, 2 + 6 + tag.length, "Exif", 0, 0, tag), ...b(0xff, 0xda, 0x00, 0x04, 1, 2, 9, 9, 0xff, 0xd9)]);
const photo = (tag: string, name = "page.jpg") => new File([jpeg(tag)], name, { type: "image/jpeg" });

let mine: string, theirs: string;
const couple = () => ({ id: "u-c", role: "couple", weddingId: mine });
type Sent = { model: string; messages: { content: unknown }[] };
let sent: Sent[] = [];
let reply: unknown = { households: [{ name: "Sharma family", headcount: 4, side: "groom", events: ["Reception"] }, { members: ["Zoya Khan"] }], notes: ["Photo 2: one name smudged"] };
let status = 200;

function form(parts: { photos?: File[]; text?: string; remarks?: string; weddingId?: string }) {
  const fd = new FormData();
  fd.set("weddingId", parts.weddingId ?? mine);
  for (const p of parts.photos ?? []) fd.append("photo", p);
  if (parts.text) fd.set("text", parts.text);
  if (parts.remarks) fd.set("remarks", parts.remarks);
  return fd;
}
const textOf = (s: Sent) => {
  const c = s.messages[1].content;
  return Array.isArray(c) ? c.filter((p) => p.type === "text").map((p) => p.text).join("\n") : String(c);
};
const imagesOf = (s: Sent) => (s.messages[1].content as { type: string; image_url?: { url: string } }[]).filter((p) => p.type === "image_url").map((p) => p.image_url!.url);

beforeAll(async () => {
  await migrateDb();
  const [w] = await db.insert(weddings).values({ slug: "scanph", brideName: "A", groomName: "B", weddingDate: new Date("2030-11-20") }).returning();
  const [o] = await db.insert(weddings).values({ slug: "scanph2", brideName: "C", groomName: "D", weddingDate: new Date("2030-11-20") }).returning();
  mine = w.id; theirs = o.id;
  await db.insert(events).values([
    { weddingId: mine, name: "Reception", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 0 },
    { weddingId: theirs, name: "Their Sangeet", startsAt: new Date(), venueName: "V", address: "X", sortOrder: 0 },
  ]);
});
beforeEach(() => {
  signedIn = couple();
  sent = []; status = 200;
  process.env.AI_API_KEY = "k";
  vi.stubGlobal("fetch", async (_url: string, init: { body: string }) => {
    sent.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] }), { status });
  });
});
afterEach(() => { vi.unstubAllGlobals(); delete process.env.AI_API_KEY; });

describe("photos of a guest list", () => {
  it("reads several pages in one go, with the remarks, and no location data leaves", async () => {
    const res = await extractDocumentAction(form({ photos: [photo("GPS-one"), photo("GPS-two")], remarks: "All groom side. R = reception only." }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(sent).toHaveLength(1);
    const imgs = imagesOf(sent[0]);
    expect(imgs).toHaveLength(2);
    for (const u of imgs) {
      expect(u.startsWith("data:image/jpeg;base64,")).toBe(true);
      expect(Buffer.from(u.split(",")[1], "base64").toString("latin1")).not.toContain("GPS");
    }
    expect(textOf(sent[0])).toContain("2 attached photos");
    expect(textOf(sent[0])).toContain("R = reception only.");
    expect(res.rows.map((r) => r.name)).toContain("Sharma family");
    expect(res.notes).toEqual(["Photo 2: one name smudged"]);
    expect(res.engine).toBe("vision");
  });

  it("only this wedding's events are offered to the reader", async () => {
    await extractDocumentAction(form({ photos: [photo("x")], weddingId: theirs }));
    const system = String(sent[0].messages[0].content);
    expect(system).toContain("Reception");
    expect(system).not.toContain("Their Sangeet");
  });

  it("more than 5 pages at once is refused, before anything is sent", async () => {
    const res = await extractDocumentAction(form({ photos: Array.from({ length: 6 }, (_, i) => photo(`p${i}`)) }));
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("Up to 5 photos") });
    expect(sent).toHaveLength(0);
  });

  it("something that isn't a photo is refused (an SVG called page.jpg)", async () => {
    const svg = new File([b("<svg onload=alert(1)>")], "page.jpg", { type: "image/jpeg" });
    const res = await extractDocumentAction(form({ photos: [photo("ok"), svg] }));
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("Photo 2 isn't") });
    expect(sent).toHaveLength(0);
  });

  it("when the reader fails, a plain message, not an error code", async () => {
    status = 402;
    const res = await extractDocumentAction(form({ photos: [photo("a"), photo("b")] }));
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("couldn't read those photos") });
    expect(JSON.stringify(res)).not.toMatch(/402|HTTP|AI_API_KEY/);
  });

  it("with photo reading switched off, a plain message", async () => {
    delete process.env.AI_API_KEY;
    const res = await extractDocumentAction(form({ photos: [photo("a")] }));
    expect(res).toMatchObject({ ok: false, error: expect.stringContaining("isn't switched on yet") });
    expect(JSON.stringify(res)).not.toContain("AI_API_KEY");
  });

  it("a helper who can only view the guest list can't use it", async () => {
    signedIn = { id: "u-v", role: "committee", weddingId: mine, side: "both", access: { site: "none", guests: "view", print: "none" } };
    expect(await extractDocumentAction(form({ photos: [photo("a")] }))).toMatchObject({ ok: false, error: "forbidden" });
    expect(sent).toHaveLength(0);
  });

  it("pasted text uses the remarks too", async () => {
    await extractDocumentAction(form({ text: "Sharma family - 4", remarks: "Numbers are headcounts." }));
    expect(textOf(sent[0])).toContain("Numbers are headcounts.");
  });
});

describe("a reply with small slips still gives the list", () => {
  it("counts written as text, too many notes, a stray bad household: the rest is kept", async () => {
    reply = {
      households: [{ name: "Thakkar family", headcount: "4", members: ["Vikas", 9876543210] }, "junk", { name: "Joshi family", side: "Groom" }],
      notes: Array.from({ length: 12 }, (_, i) => `note ${i}`),
    };
    const res = await extractDocumentAction(form({ photos: [photo("a")] }));
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.rows.map((r) => r.name)).toEqual(["Thakkar family", "Joshi family"]);
    expect(res.notes).toHaveLength(5);
  });
  it("a reply cut off for length is a plain message", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"households":[{"name":"A' }, finish_reason: "length" }] }), { status: 200 }));
    expect(await extractDocumentAction(form({ photos: [photo("a")] }))).toMatchObject({ ok: false, error: expect.stringContaining("couldn't read that photo") });
  });
});
