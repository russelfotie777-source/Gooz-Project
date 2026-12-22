<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Product extends Model
{
    use HasFactory;

    protected $fillable = [
        'name',
        'name_en',
        'slug',
        'description',
        'description_en',
        'meta_description',
        'meta_description_en',
        'specifications',
        'specifications_en',
        'product_details',
        'product_details_en',
        'more_info',
        'more_info_en',
        'brand_id',
        'reference',
        'is_active',
        'min_price',
    ];

    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'min_price' => 'decimal:2',
            'specifications' => 'array',
            'specifications_en' => 'array',
        ];
    }

    /**
     * What a shopper may see: the product itself active AND at least one
     * active variant. Price lives on variants, so a product whose variants
     * are all deactivated (or deleted, or moved to another product) used to
     * stay listed with price_from = null — the "Prix indisponible" card.
     * Every public catalogue query goes through this instead of a bare
     * where('is_active', true).
     */
    public function scopeVisibleToShoppers(Builder $query): Builder
    {
        return $query
            ->where($query->qualifyColumn('is_active'), true)
            ->whereHas('variants', fn (Builder $q) => $q->where('is_active', true));
    }

    /**
     * In-memory counterpart of scopeVisibleToShoppers() for products loaded
     * through a relation (homepage manual picks, homepage ads) — expects
     * `variants` to have been eager-loaded already filtered on is_active.
     */
    public function isVisibleToShoppers(): bool
    {
        if (! $this->is_active) {
            return false;
        }

        return $this->relationLoaded('variants')
            ? $this->variants->contains(fn (ProductVariant $v) => $v->is_active)
            : $this->variants()->where('is_active', true)->exists();
    }

    public function brand(): BelongsTo
    {
        return $this->belongsTo(Brand::class);
    }

    public function categories(): BelongsToMany
    {
        return $this->belongsToMany(Category::class)->withTimestamps();
    }

    public function variants(): HasMany
    {
        return $this->hasMany(ProductVariant::class);
    }

    public function images(): HasMany
    {
        return $this->hasMany(ProductImage::class);
    }

    public function stocks(): HasMany
    {
        return $this->hasMany(Stock::class);
    }

    public function reviews(): HasMany
    {
        return $this->hasMany(Review::class);
    }

    public function orderItems(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }

    public function favorites(): HasMany
    {
        return $this->hasMany(Favorite::class);
    }

    public function views(): HasMany
    {
        return $this->hasMany(ProductView::class);
    }
}
