import { afterEach, describe, expect, test, vi } from "vitest";
import { ApiValidationError, getDeliveryEstimate, OutOfDeliveryZoneError, quoteDelivery } from "@/lib/api";

function respond(status: number, body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }))
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("delivery zone", () => {
  test("a quote for a point within the zone returns its fee", async () => {
    respond(200, { delivery_fee: 1250, distance_km: 4.2, warehouse: { id: 1, name: "Entrepôt Akwa" } });

    await expect(quoteDelivery("token", 4.06, 9.72)).resolves.toMatchObject({ delivery_fee: 1250 });
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/delivery/quote"),
      expect.objectContaining({ method: "POST", body: JSON.stringify({ latitude: 4.06, longitude: 9.72 }) })
    );
  });

  test("a quote beyond the maximum distance is told apart as out of zone", async () => {
    respond(422, { message: "Hors zone", out_of_zone: true, distance_km: 201.3, max_delivery_km: 30 });

    const error = await quoteDelivery("token", 3.87, 11.52).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OutOfDeliveryZoneError);
    expect(error).toMatchObject({ distanceKm: 201.3, maxDeliveryKm: 30, status: 422 });
  });

  test("the public quartier estimate recognizes out of zone too", async () => {
    respond(422, { message: "Hors zone", out_of_zone: true, distance_km: 201.3, max_delivery_km: 30 });

    await expect(getDeliveryEstimate(12)).rejects.toBeInstanceOf(OutOfDeliveryZoneError);
  });

  test("any other refusal stays a plain error", async () => {
    respond(422, { message: "Aucun entrepôt actif", errors: {} });

    const error = await quoteDelivery("token", 4.06, 9.72).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiValidationError);
    expect(error).not.toBeInstanceOf(OutOfDeliveryZoneError);
  });
});
