// @vitest-environment node
import sharp from "sharp";
import { afterEach, describe, expect, test, vi } from "vitest";
import { photoDataUri, shareCardName } from "@/lib/shareCard";

describe("shareCardName", () => {
  test("keeps a normal product name as is, whitespace flattened", () => {
    expect(shareCardName("  Routeur  TP-Link\nArcher C6 ")).toBe("Routeur TP-Link Archer C6");
  });

  test("cuts a long name on a word boundary with an ellipsis", () => {
    const long = "Caméra de surveillance IP extérieure ".repeat(5);
    const result = shareCardName(long);

    expect(result.length).toBeLessThanOrEqual(80);
    expect(result.endsWith("…")).toBe(true);
    expect(result).not.toMatch(/\s…$/);
  });
});

describe("photoDataUri", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("re-encodes the photo (AVIF in production) to a 500x500 JPEG data URI", async () => {
    const avif = await sharp({ create: { width: 800, height: 400, channels: 3, background: "#3366ff" } })
      .avif()
      .toBuffer();
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array(avif), { status: 200 })));

    const uri = await photoDataUri("https://cdn.example/products/1.avif");

    expect(uri).toMatch(/^data:image\/jpeg;base64,/);
    const meta = await sharp(Buffer.from(uri!.split(",")[1], "base64")).metadata();
    expect(meta).toMatchObject({ format: "jpeg", width: 500, height: 500 });
  });

  test("returns null instead of failing when the photo is missing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    expect(await photoDataUri("https://cdn.example/missing.avif")).toBeNull();
  });

  test("returns null when the file isn't a readable image", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>oops</html>", { status: 200 })));
    expect(await photoDataUri("https://cdn.example/broken.avif")).toBeNull();
  });

  test("returns null when the request itself fails (timeout, network)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("timeout"))));
    expect(await photoDataUri("https://cdn.example/slow.avif")).toBeNull();
  });
});
