<?php

namespace App\Http\Requests\ProductImage;

use App\Services\ImageResizer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreProductImageRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'image' => ['required', ImageResizer::uploadRule(), 'max:4096'],
            // Must belong to the product in the URL — otherwise the image is
            // stored with product_id = that product but product_variant_id
            // pointing at another product's variant, the same split that
            // left product cards without photos (see ProductVariantObserver).
            'product_variant_id' => [
                'nullable',
                'integer',
                Rule::exists('product_variants', 'id')->where('product_id', $this->route('product')?->id),
            ],
            'is_primary' => ['boolean'],
            'alt_text' => ['nullable', 'string', 'max:255'],
        ];
    }
}
