<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Banner extends Model
{
    /**
     * Every place of the site that shows banners (admin label + size in
     * admin/lib/bannerLocations.ts, where each one is displayed in the
     * frontend's HomePage/CategoryPage/ProductPage).
     */
    public const LOCATIONS = [
        'homepage',         // Home: main carousel (desktop)
        'homepage_mobile',  // Home: scrolling cards (phones)
        'homepage_ad_1',    // Home: side slot 1 (instead of the flash-sale card)
        'homepage_ad_2',    // Home: side slot 2 (instead of the mystery-box card)
        'home_strip',       // Home: 3 strips under "Produits populaires"
        'home_promo',       // Home: promo carousel
        'home_promo_side',  // Home: panel next to the promo carousel (GIF)
        'home_wide',        // Home: full-width banner
        'home_deal',        // Home: 2 banners under "Meilleures ventes"
        'promo_banner',     // Home + category pages: bottom ad banner
        'category',         // Category pages: top carousel
        'product',          // Product page: ad banner
        'search',           // Not displayed anywhere (kept for old rows)
        'checkout',         // Not displayed anywhere (kept for old rows)
    ];

    /** none: image only; internal: a path of the site (/boutique, #nouveautes). */
    public const LINK_TYPES = ['none', 'internal', 'external', 'product'];

    protected $fillable = [
        'title',
        'description',
        'show_overlay',
        'image',
        'mobile_image',
        'link_url',
        'link_type',
        'product_id',
        'location',
        'position',
        'starts_at',
        'ends_at',
        'is_active',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'show_overlay' => 'boolean',
            'position' => 'integer',
            'starts_at' => 'datetime',
            'ends_at' => 'datetime',
        ];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }
}
