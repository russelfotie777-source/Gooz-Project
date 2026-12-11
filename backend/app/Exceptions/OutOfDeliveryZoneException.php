<?php

namespace App\Exceptions;

use RuntimeException;

/**
 * A home delivery point (GPS position / map pin, not a listed quartier)
 * outside the GPS delivery zone: further than the admin-set max_delivery_km
 * (DeliverySetting) from config('delivery.gps_zone'), Douala. A
 * RuntimeException like the calculator's other refusal ("no active
 * warehouse"), so callers that only catch that keep refusing it; the ones
 * that care tell the shopper the zone isn't served rather than showing a
 * generic error.
 */
class OutOfDeliveryZoneException extends RuntimeException
{
    public function __construct(
        public readonly float $distanceKm,
        public readonly float $maxDeliveryKm,
    ) {
        parent::__construct('Cette adresse est hors de notre zone de livraison.');
    }

    /**
     * @return array{message: string, out_of_zone: true, distance_km: float, max_delivery_km: float}
     */
    public function toResponseArray(): array
    {
        return [
            'message' => $this->getMessage(),
            'out_of_zone' => true,
            'distance_km' => round($this->distanceKm, 2),
            'max_delivery_km' => $this->maxDeliveryKm,
        ];
    }
}
