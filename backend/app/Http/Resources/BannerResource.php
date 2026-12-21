<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class BannerResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'title' => $this->title,
            'description' => $this->description,
            'show_overlay' => $this->show_overlay,
            'image' => $this->image,
            'mobile_image' => $this->mobile_image,
            'link_url' => $this->link_url,
            'link_type' => $this->link_type,
            'product' => new ProductResource($this->whenLoaded('product')),
            'location' => $this->location,
            'position' => $this->position,
            'starts_at' => $this->starts_at,
            'ends_at' => $this->ends_at,
            'is_active' => $this->is_active,
        ];
    }
}
