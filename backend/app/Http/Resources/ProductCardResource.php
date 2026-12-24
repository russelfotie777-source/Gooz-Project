<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Str;

/**
 * A product as a catalogue card needs it (?fields=card on the product
 * lists): name, short description, photos, prices, brand, categories.
 * Leaves out the product page's long texts (full description,
 * specifications, details, more info, their English versions) and the
 * variants' internal figures — on a 40-product homepage row that's most of
 * the JSON, which the storefront then also had to embed in every page's
 * HTML. Same shape as ProductResource for what it keeps, so a card reads
 * either one; the left-out texts come back empty, not missing.
 */
class ProductCardResource extends JsonResource
{
    /** Cards show two lines of description at most. */
    public const EXCERPT_LENGTH = 160;

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'name_en' => $this->name_en,
            'slug' => $this->slug,
            'description' => self::excerpt($this->description),
            'description_en' => self::excerpt($this->description_en),
            'meta_description' => null,
            'meta_description_en' => null,
            'specifications' => [],
            'specifications_en' => [],
            'product_details' => null,
            'product_details_en' => null,
            'more_info' => null,
            'more_info_en' => null,
            'price_from' => $this->whenLoaded('variants', function () {
                $prices = $this->variants->map(
                    fn ($variant) => $variant->is_promotion && $variant->promo_price
                        ? $variant->promo_price
                        : $variant->base_price
                );

                return $prices->isEmpty() ? null : $prices->min();
            }),
            'reference' => $this->reference,
            'is_active' => $this->is_active,
            'brand' => $this->whenLoaded('brand', fn () => $this->brand ? [
                'id' => $this->brand->id,
                'name' => $this->brand->name,
                'slug' => $this->brand->slug,
                'logo' => $this->brand->logo,
            ] : null),
            'categories' => $this->whenLoaded('categories', fn () => $this->categories->map(fn ($category) => [
                'id' => $category->id,
                'name' => $category->name,
                'name_en' => $category->name_en,
                'slug' => $category->slug,
            ])->values()),
            // A card shows the thumbnail (400px) when there is one: one URL
            // per photo instead of two.
            'images' => $this->whenLoaded('images', fn () => $this->images->map(fn ($image) => [
                'id' => $image->id,
                'image_url' => $image->thumbnail_url ?: $image->image_url,
                'thumbnail_url' => null,
                'is_primary' => $image->is_primary,
                'alt_text' => $image->alt_text,
                'product_variant_id' => $image->product_variant_id,
            ])->values()),
            'variants' => $this->whenLoaded('variants', fn () => $this->variants->map(fn ($variant) => [
                'id' => $variant->id,
                'product_id' => $variant->product_id,
                'name' => $variant->name,
                'display_name' => $variant->name ?: collect([$variant->size, $variant->color, $variant->material])
                    ->filter()
                    ->join(' · ') ?: null,
                'size' => $variant->size,
                'color' => $variant->color,
                'material' => $variant->material,
                'base_price' => $variant->base_price,
                'promo_price' => $variant->promo_price,
                'is_promotion' => $variant->is_promotion,
                'price' => $variant->is_promotion && $variant->promo_price ? $variant->promo_price : $variant->base_price,
                'barcode' => $variant->barcode,
                'is_active' => $variant->is_active,
            ])->values()),
            'created_at' => $this->created_at,
            'updated_at' => $this->updated_at,
        ];
    }

    public static function excerpt(?string $text): ?string
    {
        if ($text === null) {
            return null;
        }

        $flat = trim((string) preg_replace('/\s+/u', ' ', $text));

        return $flat === '' ? null : Str::limit($flat, self::EXCERPT_LENGTH);
    }
}
