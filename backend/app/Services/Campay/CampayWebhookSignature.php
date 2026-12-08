<?php

namespace App\Services\Campay;

/**
 * Campay signs every callback with a JWT (HS256) made with the application's
 * webhook key, sent as the `signature` parameter. Verified by hand — a
 * single HMAC — rather than pulling in a JWT library for it.
 */
class CampayWebhookSignature
{
    /** Clock difference tolerated on the token's exp/nbf claims. */
    private const LEEWAY_SECONDS = 300;

    public static function isValid(string $jwt, string $key): bool
    {
        $parts = explode('.', $jwt);
        if (count($parts) !== 3 || $key === '') {
            return false;
        }

        [$encodedHeader, $encodedPayload, $encodedSignature] = $parts;

        $header = json_decode(self::base64UrlDecode($encodedHeader), true);
        if (! is_array($header) || ($header['alg'] ?? null) !== 'HS256') {
            return false;
        }

        $expected = hash_hmac('sha256', $encodedHeader.'.'.$encodedPayload, $key, true);
        if (! hash_equals($expected, self::base64UrlDecode($encodedSignature))) {
            return false;
        }

        $payload = json_decode(self::base64UrlDecode($encodedPayload), true);
        if (! is_array($payload)) {
            return false;
        }

        $now = time();
        if (isset($payload['exp']) && is_numeric($payload['exp']) && $now > $payload['exp'] + self::LEEWAY_SECONDS) {
            return false;
        }
        if (isset($payload['nbf']) && is_numeric($payload['nbf']) && $now < $payload['nbf'] - self::LEEWAY_SECONDS) {
            return false;
        }

        return true;
    }

    private static function base64UrlDecode(string $value): string
    {
        $remainder = strlen($value) % 4;
        if ($remainder) {
            $value .= str_repeat('=', 4 - $remainder);
        }

        return (string) base64_decode(strtr($value, '-_', '+/'), true);
    }
}
