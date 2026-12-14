<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;

/**
 * A brand plus its page introduction: description (French) and
 * description_en, with no fallback from one to the other on the storefront.
 * Only the brand endpoints use it: brands embedded in products or homepage
 * sections stay on the lean BrandResource, so every product doesn't carry
 * its brand's paragraphs.
 */
class BrandWithIntroResource extends BrandResource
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
