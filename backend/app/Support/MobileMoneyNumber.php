<?php

namespace App\Support;

/**
 * A Cameroonian mobile money number (MTN, Orange): 9 digits starting with 6,
 * however the shopper typed it ("6 70 00 00 00", "+237670000000",
 * "00237670000000").
 *
 * Strict on purpose. Keeping "the last 9 digits of whatever was typed" used
 * to turn a foreign number (+33 6 12 34 56 78) into a valid-looking
 * Cameroonian one (237612345678) — and the payment request went to a
 * stranger's phone.
 */
final class MobileMoneyNumber
{
    public const INVALID_MESSAGE = 'Numéro Mobile Money invalide : saisissez un numéro camerounais MTN ou Orange (9 chiffres commençant par 6).';

    /** "237" + the 9 local digits, or null when it isn't a Cameroonian mobile number. */
    public static function international(?string $phone): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $phone);

        if (str_starts_with($digits, '00')) {
            $digits = substr($digits, 2);
        }

        if (strlen($digits) === 12 && str_starts_with($digits, '237')) {
            $digits = substr($digits, 3);
        }

        return preg_match('/^6\d{8}$/', $digits) ? '237'.$digits : null;
    }

    public static function isValid(?string $phone): bool
    {
        return self::international($phone) !== null;
    }

    /** Whether two numbers are the same mobile money account (false if either is invalid). */
    public static function same(?string $a, ?string $b): bool
    {
        $a = self::international($a);

        return $a !== null && $a === self::international($b);
    }

    /** Validation rule for a "payment_phone" field. */
    public static function rule(): \Closure
    {
        return function (string $attribute, mixed $value, \Closure $fail): void {
            if (! is_string($value) || ! self::isValid($value)) {
                $fail(self::INVALID_MESSAGE);
            }
        };
    }
}
