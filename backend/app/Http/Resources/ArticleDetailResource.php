<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;

/** One article with its body, FAQ and recommended products. */
class ArticleDetailResource extends ArticleResource
{
    public function toArray(Request $request): array
    {
        return [
            ...parent::toArray($request),
            'content' => $this->content,
            'content_en' => $this->content_en,
            'faq' => $this->faq ?? [],
            'faq_en' => $this->faq_en ?? [],
            'products' => ProductResource::collection($this->whenLoaded('products')),
        ];
    }
}
