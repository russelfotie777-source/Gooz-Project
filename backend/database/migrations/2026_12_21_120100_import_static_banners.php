<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The banners that were hardcoded in the frontend (lib/homeBanners.ts,
     * HeroCardCarousel, PromoBanner, the product page's fallback) become ordinary admin banners, with the
     * same images, texts and links, so they can be replaced, reordered or
     * switched off from the admin. A slot that already has a banner is left
     * alone. The images stay where they are (the media bucket's static/
     * prefix, or the site's own /images/ for the wide banner) and are never
     * deleted when replaced (see Admin\BannerController).
     */
    private const BANNERS = [
        'homepage_mobile' => [
            ['hero/card-welcome.avif', 'Bienvenue chez Shopitech — 15% de cashback', 'none', null],
            ['hero/hero-blender.avif', 'Blender Hisense', 'none', null],
            ['hero/hero-asus.avif', 'ASUS ZenBook Pro', 'none', null],
            ['hero/hero-hp.avif', 'HP Spectre X360', 'none', null],
            ['hero/hero-airpod.avif', 'AirPods Pro', 'none', null],
            ['hero/hero-souris.avif', 'Souris Logitech', 'none', null],
        ],
        'home_strip' => [
            ['home/strip-1.png', 'Méga offres du jour', 'internal', '#mega-offres'],
            ['home/strip-2.png', 'Nouveautés', 'internal', '#nouveautes'],
            ['home/strip-3.png', 'Livraison rapide à Douala', 'internal', '/frais-livraison'],
        ],
        'home_promo' => [
            ['home/promo-1.png', 'Méga soldes tech', 'internal', '#mega-offres'],
            ['home/promo-2.png', 'Nouveautés de la semaine', 'internal', '#nouveautes'],
            ['home/promo-3.png', 'Sécurisez votre maison', 'internal', '/boutique'],
            ['home/promo-4.png', 'Réseau & WiFi pour pros', 'internal', '/boutique'],
            ['home/promo-5.png', 'Livraison rapide à Douala', 'internal', '/frais-livraison'],
        ],
        'home_promo_side' => [
            ['home/promo-side.gif', 'Nouveau : montres connectées', 'internal', '/boutique'],
        ],
        'home_wide' => [
            ['SITE:/images/home/wide-1.png', 'Comment acheter sur Shopitech', 'internal', '/comment-acheter', 'SITE:/images/home/wide-1-mobile.svg'],
        ],
        'home_deal' => [
            ['home/deal-1.png', 'Découvrez toute la boutique', 'internal', '/boutique'],
            ['home/deal-2.png', "Besoin d'aide ? Notre équipe vous répond", 'internal', '/aide'],
        ],
        'promo_banner' => [
            ['promo/camon-banner.png', 'Publicité CAMON Slim', 'none', null],
        ],
        // Was the product page's fallback while it had no banner.
        'product' => [
            ['product/ad-banner.jpg', 'Publicité', 'none', null],
        ],
    ];

    public function up(): void
    {
        // Same public bucket the frontend's staticAssetUrl() reads
        // (NEXT_PUBLIC_MEDIA_URL/static/...). Not a secret: it's in every
        // page of the site.
        $static = rtrim(config('filesystems.disks.s3.url') ?: 'https://pub-4828b3cdf0dc49c2ad384fa80a0b7fb3.r2.dev', '/').'/static/';
        $site = rtrim((string) config('app.frontend_url'), '/');
        $url = fn (?string $path) => $path === null ? null
            : (str_starts_with($path, 'SITE:') ? $site.substr($path, 5) : $static.$path);

        $position = (int) DB::table('banners')->max('position');
        $now = now();

        foreach (self::BANNERS as $location => $banners) {
            if (DB::table('banners')->where('location', $location)->exists()) {
                continue;
            }

            foreach ($banners as $banner) {
                DB::table('banners')->insert([
                    'title' => $banner[1],
                    'image' => $url($banner[0]),
                    'mobile_image' => $url($banner[4] ?? null),
                    'link_type' => $banner[2],
                    'link_url' => $banner[3],
                    'location' => $location,
                    'position' => ++$position,
                    // Images that already carry their own text.
                    'show_overlay' => false,
                    'is_active' => true,
                    'starts_at' => null,
                    'ends_at' => null,
                    'created_at' => $now,
                    'updated_at' => $now,
                ]);
            }
        }
    }

    public function down(): void
    {
        DB::table('banners')->whereIn('location', array_keys(self::BANNERS))->delete();
    }
};
