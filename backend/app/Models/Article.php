<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * A storefront blog post (/blog) — see the create_articles_table migration.
 */
class Article extends Model
{
    use HasFactory;

    /** conseil = "Astuces", guide = "Guides d'achat", actualite = "Actualités". */
    public const TYPES = ['conseil', 'guide', 'actualite'];

    protected $fillable = [
        'type',
        'title',
        'title_en',
        'slug',
        'excerpt',
        'excerpt_en',
        'content',
        'content_en',
        'meta_description',
        'meta_description_en',
        'faq',
        'faq_en',
        'cover_image',
        'is_published',
        'published_at',
    ];

    protected function casts(): array
    {
        return [
            'faq' => 'array',
            'faq_en' => 'array',
            'is_published' => 'boolean',
            'published_at' => 'datetime',
        ];
    }

    /** Published, and not scheduled for later. */
    public function scopePublished(Builder $query): Builder
    {
        return $query->where('is_published', true)
            ->whereNotNull('published_at')
            ->where('published_at', '<=', now());
    }

    public function isPublic(): bool
    {
        return $this->is_published && $this->published_at !== null && $this->published_at->lte(now());
    }

    /** The English page shows English text once the title and body exist in English. */
    public function isTranslated(): bool
    {
        return filled($this->title_en) && filled($this->content_en);
    }

    public function products(): BelongsToMany
    {
        return $this->belongsToMany(Product::class)->withPivot('position')->orderByPivot('position');
    }
}
