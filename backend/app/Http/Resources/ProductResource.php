<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class ProductResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            // English texts (null = not translated yet; see the migration
            // that added them). The storefront picks per page language.
            'name_en' => $this->name_en,
            'slug' => $this->slug,
            'description' => $this->description,
            'meta_description' => $this->meta_description,
            'description_en' => $this->description_en,
            'meta_description_en' => $this->meta_description_en,
            'specifications' => $this->specifications ?? [],
            'specifications_en' => $this->specifications_en ?? [],
            'product_details' => $this->product_details,
            'product_details_en' => $this->product_details_en,
            'more_info' => $this->more_info,
            'more_info_en' => $this->more_info_en,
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
            'brand' => new BrandResource($this->whenLoaded('brand')),
            'categories' => CategoryResource::collection($this->whenLoaded('categories')),
            'images' => ProductImageResource::collection($this->whenLoaded('images')),
            'variants' => ProductVariantResource::collection($this->whenLoaded('variants')),
            'stock_quantity' => $this->whenLoaded(
                'stocks',
                fn () => $this->stocks->sum(fn ($stock) => $stock->quantity_available - $stock->quantity_reserved)
            ),
            'created_at' => $this->created_at,
            'updated_at' => $this->updated_at,
        ];
    }
}
