<?php

namespace App\Http\Requests\Banner;

use App\Models\Banner;
use App\Services\ImageResizer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateBannerRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'title' => ['sometimes', 'required', 'string', 'min:3', 'max:100'],
            'description' => ['nullable', 'string'],
            'show_overlay' => ['boolean'],
            'image' => ['nullable', ImageResizer::uploadRule(), 'max:8192'],
            'mobile_image' => ['nullable', ImageResizer::uploadRule(), 'max:8192'],
            'remove_mobile_image' => ['boolean'],
            'link_type' => ['sometimes', 'required', Rule::in(Banner::LINK_TYPES)],
            'link_url' => [
                Rule::requiredIf(in_array($this->link_type, ['external', 'internal'], true)),
                'nullable',
                'max:2048',
                $this->link_type === 'internal' ? 'regex:/^[\/#]/' : 'url',
            ],
            'product_id' => [Rule::requiredIf($this->link_type === 'product'), 'nullable', 'integer', 'exists:products,id'],
            'location' => ['sometimes', 'required', Rule::in(Banner::LOCATIONS)],
            'starts_at' => ['nullable', 'date'],
            'ends_at' => ['nullable', 'date', 'after:starts_at'],
            'is_active' => ['boolean'],
            // Reordering from the admin list (swap with a neighbour).
            'position' => ['sometimes', 'integer', 'min:0'],
        ];
    }
}
