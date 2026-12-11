<?php

namespace App\Services;

use App\Exceptions\OutOfDeliveryZoneException;
use App\Models\DeliverySetting;
use App\Models\Neighborhood;
use App\Models\Warehouse;
use RuntimeException;

class DeliveryFeeCalculator
{
    private const EARTH_RADIUS_KM = 6371;

    /**
     * @return array{fee: float, distance_km: float, warehouse: Warehouse}
     *
     * @throws RuntimeException when no active warehouse has coordinates
     */
    public function calculate(float $latitude, float $longitude, int $itemCount): array
    {
        $warehouse = $this->nearestActiveWarehouse($latitude, $longitude);

        if (! $warehouse) {
            throw new RuntimeException('Aucun entrepôt actif disponible pour calculer la livraison.');
        }

        $distanceKm = $this->distanceInKm(
            $latitude,
            $longitude,
            (float) $warehouse->latitude,
            (float) $warehouse->longitude
        );

        $fee = $this->feeForDistance($distanceKm, $itemCount);

        return [
            'fee' => $fee,
            'distance_km' => round($distanceKm, 2),
            'warehouse' => $warehouse,
        ];
    }

    /**
     * Whether home delivery is offered at this point. A listed quartier
     * (its stored coordinates, as the checkout sends them) always is —
     * whatever its city. Any other point (a shopper's GPS position / map
     * pin, for a quartier the list doesn't have) only within the GPS zone:
     * max_delivery_km (DeliverySetting) around config('delivery.gps_zone'),
     * i.e. Douala. Null max_delivery_km = no limit.
     *
     * @throws OutOfDeliveryZoneException
     */
    public function assertDeliverable(float $latitude, float $longitude): void
    {
        $maxDeliveryKm = DeliverySetting::current()->max_delivery_km;
        if ($maxDeliveryKm === null || $this->isListedNeighborhood($latitude, $longitude)) {
            return;
        }

        $distanceKm = $this->distanceInKm(
            $latitude,
            $longitude,
            (float) config('delivery.gps_zone.latitude'),
            (float) config('delivery.gps_zone.longitude')
        );

        if ($distanceKm > $maxDeliveryKm) {
            throw new OutOfDeliveryZoneException($distanceKm, $maxDeliveryKm);
        }
    }

    /** A listed quartier's stored coordinates, to ~10 cm (float round trip). */
    private function isListedNeighborhood(float $latitude, float $longitude): bool
    {
        $epsilon = 0.000001;

        return Neighborhood::query()
            ->whereBetween('latitude', [$latitude - $epsilon, $latitude + $epsilon])
            ->whereBetween('longitude', [$longitude - $epsilon, $longitude + $epsilon])
            ->exists();
    }

    public function nearestActiveWarehouse(float $latitude, float $longitude): ?Warehouse
    {
        return Warehouse::query()
            ->where('is_active', true)
            ->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->get()
            ->sortBy(fn (Warehouse $warehouse) => $this->distanceInKm(
                $latitude,
                $longitude,
                (float) $warehouse->latitude,
                (float) $warehouse->longitude
            ))
            ->first();
    }

    private function feeForDistance(float $distanceKm, int $itemCount): float
    {
        $settings = DeliverySetting::current();

        $billableDistance = max(0, $distanceKm - $settings->free_radius_km);
        $extraItems = max(0, $itemCount - $settings->free_item_count);

        $fee = $settings->base_fee
            + $billableDistance * $settings->price_per_km
            + $extraItems * $settings->price_per_extra_item;

        $fee = max($fee, $settings->min_fee);
        $fee = min($fee, $settings->max_fee);

        return round($fee, 2);
    }

    private function distanceInKm(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $lat1Rad = deg2rad($lat1);
        $lat2Rad = deg2rad($lat2);
        $deltaLat = deg2rad($lat2 - $lat1);
        $deltaLng = deg2rad($lng2 - $lng1);

        $a = sin($deltaLat / 2) ** 2
            + cos($lat1Rad) * cos($lat2Rad) * sin($deltaLng / 2) ** 2;
        $c = 2 * atan2(sqrt($a), sqrt(1 - $a));

        return self::EARTH_RADIUS_KM * $c;
    }
}
