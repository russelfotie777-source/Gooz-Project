<?php

namespace App\Services\Payments;

use RuntimeException;

/**
 * A payment error whose message is written for the shopper, in French:
 * shown as is (checkout, retry, "confirm on your phone" screen).
 *
 * Every other exception from the payment flow is technical ("Campay is
 * unreachable: cURL error 28…", an aggregator's raw error body): logged,
 * and replaced by PaymentUserException::GENERIC before reaching a shopper.
 */
class PaymentUserException extends RuntimeException
{
    public const GENERIC = 'Le service de paiement ne répond pas pour le moment. Veuillez réessayer dans quelques instants.';

    /** What a shopper may read about $e. */
    public static function messageFor(\Throwable $e): string
    {
        return $e instanceof self ? $e->getMessage() : self::GENERIC;
    }
}
