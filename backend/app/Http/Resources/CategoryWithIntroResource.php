<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;

/**
 * A category plus its page introduction, one per site language (no fallback
 * from one to the other on the storefront). Only the category endpoints use
 * it: categories embedded in products or homepage sections stay on the lean
 * CategoryResource, so every product doesn't carry two paragraphs per
 * category.
 */
class CategoryWithIntroResource extends CategoryResource
{
    public function toArray(Request $request): array
    {
        return [
            ...parent::toArray($request),
            'description' => $this->description,
            'description_en' => $this->description_en,
        ];
    }
}
