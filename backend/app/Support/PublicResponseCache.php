<?php

namespace App\Support;

use Illuminate\Support\Facades\Cache;

/**
 * Server-side cache of the public catalogue's JSON responses (products,
 * categories, banners...), see CachePublicResponse.
 *
 * Every cached entry's key embeds a "generation" number. Flushing bumps it:
 * the old entries simply stop being read and expire on their own, so a
 * flush is one cache write whatever the cache store (no tag support or key
 * scan needed). It is called wherever the admin changes something shoppers
 * see, the same place the storefront's own cache is revalidated
 * (RevalidateFrontendCache).
 */
class PublicResponseCache
{
    private const GENERATION_KEY = 'public-response:generation';

    public static function generation(): int
    {
        return (int) Cache::get(self::GENERATION_KEY, 0);
    }

    public static function flush(): void
    {
        // increment() is atomic on Redis; on a missing key it starts at 1.
        Cache::increment(self::GENERATION_KEY);
    }

    public static function key(string $path, array $query): string
    {
        // Same parameters in a different order are the same request.
        ksort($query);

        return 'public-response:'.self::generation().':'.sha1($path.'?'.http_build_query($query));
    }
}
