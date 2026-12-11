// Reverse geocoding for the checkout's map pin (CheckoutLocationMap): which
// quartier and city a point is in, to prefill the delivery address when the
// shopper's quartier isn't in the list. OpenStreetMap's Nominatim, same data
// as the map tiles. Its usage policy allows this light, user-driven use from
// the browser (at most ~1 request/second — callers debounce pin moves); a
// sustained high volume would call for a self-hosted or paid geocoder.

const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse";

export interface ReversePlace {
  /** Quartier the point is in, e.g. "Logpom" — null when OSM has none there. */
  quartier: string | null;
  /** City, without its arrondissement number ("Douala V" -> "Douala"). */
  city: string | null;
}

type NominatimAddress = Partial<
  Record<
    | "neighbourhood"
    | "suburb"
    | "quarter"
    | "city_district"
    | "town"
    | "village"
    | "hamlet"
    | "city"
    | "municipality",
    string
  >
>;

/**
 * Picks quartier and city from a Nominatim `address`. In Cameroon OSM puts
 * the quartier in `suburb` (Logpom, Bonamoudourou...), a wider area in
 * `town` (Makepe, Deido), and the arrondissement in `city` ("Douala V").
 */
export function placeFromNominatim(address: NominatimAddress | undefined): ReversePlace {
  if (!address) return { quartier: null, city: null };

  const quartier =
    address.neighbourhood ??
    address.suburb ??
    address.quarter ??
    address.town ??
    address.village ??
    address.hamlet ??
    address.city_district ??
    null;
  const rawCity = address.city ?? address.municipality ?? null;
  const city = rawCity ? rawCity.replace(/\s+[IVX]+$/, "").trim() || null : null;

  return { quartier: quartier?.trim() || null, city };
}

export async function reverseGeocode(
  latitude: number,
  longitude: number,
  lang: string,
  signal?: AbortSignal
): Promise<ReversePlace> {
  const params = new URLSearchParams({
    format: "jsonv2",
    lat: String(latitude),
    lon: String(longitude),
    // Street level: precise enough to land in the right quartier.
    zoom: "16",
    addressdetails: "1",
    "accept-language": lang,
  });
  const res = await fetch(`${NOMINATIM_REVERSE_URL}?${params}`, { signal });
  if (!res.ok) throw new Error(`reverse geocoding failed: ${res.status}`);
  const body = (await res.json()) as { address?: NominatimAddress };
  return placeFromNominatim(body.address);
}
