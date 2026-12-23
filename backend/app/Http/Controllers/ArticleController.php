<?php

namespace App\Http\Controllers;

use App\Http\Resources\ArticleDetailResource;
use App\Http\Resources\ArticleResource;
use App\Models\Article;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * The storefront blog (/blog): published articles only — drafts and
 * articles scheduled for later stay invisible here.
 */
class ArticleController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $perPage = min((int) $request->query('per_page', 12), 100) ?: 12;

        $articles = Article::query()
            ->published()
            ->when(
                in_array($request->query('type'), Article::TYPES, true),
                fn ($q) => $q->where('type', $request->query('type'))
            )
            ->orderByDesc('published_at')
            ->orderByDesc('id')
            ->paginate($perPage);

        return ArticleResource::collection($articles);
    }

    public function show(Article $article): ArticleDetailResource
    {
        if (! $article->isPublic()) {
            throw new NotFoundHttpException;
        }

        // Only products the shop actually shows, ready for product cards.
        $article->load(['products' => fn ($q) => $q->visibleToShoppers()->with([
            'brand',
            'categories',
            'images',
            'variants' => fn ($v) => $v->where('is_active', true),
        ])]);

        return new ArticleDetailResource($article);
    }
}
