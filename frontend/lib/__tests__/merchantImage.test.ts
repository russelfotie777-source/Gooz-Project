// @vitest-environment node
import sharp from "sharp";
import { describe, expect, test } from "vitest";
import { toMerchantJpeg } from "@/lib/merchantImage";

describe("toMerchantJpeg", () => {
  test("turns an AVIF photo into a JPEG of the same size", async () => {
    const avif = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: "#3366ff" } })
      .avif()
      .toBuffer();

    const meta = await sharp(await toMerchantJpeg(avif)).metadata();

    expect(meta.format).toBe("jpeg");
    expect([meta.width, meta.height]).toEqual([1024, 1024]);
  });

  test("caps an oversized upload without enlarging small ones", async () => {
    const huge = await sharp({ create: { width: 4000, height: 2000, channels: 3, background: "#ffffff" } })
      .png()
      .toBuffer();

    const meta = await sharp(await toMerchantJpeg(huge)).metadata();

    expect([meta.width, meta.height]).toEqual([2000, 1000]);
  });
});
