import { describe, expect, it } from "vitest";
import { bannersAt, bannerTarget } from "../bannerLink";
import type { Banner, Product } from "../types";

const banner = (over: Partial<Banner>): Banner => ({
  id: 1,
  title: "Bannière",
  description: null,
  show_overlay: false,
  image: "https://cdn.example/b.png",
  mobile_image: null,
  link_url: null,
  link_type: "none",
  product: null,
  location: "home_strip",
  position: 1,
  starts_at: null,
  ends_at: null,
  is_active: true,
  ...over,
});

describe("bannerTarget", () => {
  it("has no link for an image-only banner", () => {
    expect(bannerTarget(banner({ link_type: "none", link_url: "/boutique" }))).toBeNull();
  });

  it("keeps internal links on the site", () => {
    expect(bannerTarget(banner({ link_type: "internal", link_url: "#nouveautes" }))).toEqual({
      href: "#nouveautes",
      external: false,
    });
  });

  it("opens other sites in a new tab", () => {
    expect(bannerTarget(banner({ link_type: "external", link_url: "https://x.example" }))).toEqual({
      href: "https://x.example",
      external: true,
    });
  });

  it("links to the product page, or nowhere once the product is offline", () => {
    const product = { id: 7, slug: "camera" } as Product;
    expect(bannerTarget(banner({ link_type: "product", product }))).toEqual({
      href: "/products/7-camera",
      external: false,
    });
    expect(bannerTarget(banner({ link_type: "product", product: null, link_url: "https://x.example" }))).toBeNull();
  });
});

describe("bannersAt", () => {
  it("keeps one slot's banners in API order", () => {
    const list = [
      banner({ id: 1, location: "home_deal" }),
      banner({ id: 2, location: "home_strip" }),
      banner({ id: 3, location: "home_deal" }),
    ];
    expect(bannersAt(list, "home_deal").map((b) => b.id)).toEqual([1, 3]);
  });
});
