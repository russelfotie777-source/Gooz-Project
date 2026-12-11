import { describe, expect, test } from "vitest";
import { placeFromNominatim } from "@/lib/geocode";

describe("placeFromNominatim", () => {
  test("takes the quartier from suburb and drops the arrondissement number", () => {
    // Real Nominatim answer for a point in Logpom, Douala.
    expect(
      placeFromNominatim({
        suburb: "Logpom",
        town: "Makepe",
        city: "Douala V",
        municipality: "Communauté urbaine de Douala",
      })
    ).toEqual({ quartier: "Logpom", city: "Douala" });
  });

  test("prefers a finer neighbourhood when OSM has one", () => {
    expect(placeFromNominatim({ neighbourhood: "Carrefour Agip", suburb: "Bonamoussadi", city: "Douala V" })).toEqual({
      quartier: "Carrefour Agip",
      city: "Douala",
    });
  });

  test("falls back to the wider area, then nothing", () => {
    expect(placeFromNominatim({ town: "Deido", city: "Douala I" })).toEqual({ quartier: "Deido", city: "Douala" });
    expect(placeFromNominatim({ city: "Yaoundé" })).toEqual({ quartier: null, city: "Yaoundé" });
    expect(placeFromNominatim(undefined)).toEqual({ quartier: null, city: null });
  });
});
