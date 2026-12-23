<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Article\SaveArticleRequest;
use App\Http\Resources\ArticleDetailResource;
use App\Http\Resources\ArticleResource;
use App\Jobs\RevalidateFrontendCache;
use App\Models\Article;
use App\Services\ImageResizer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

/**
 * Blog articles from the admin panel (Gestion de contenu > Blog). Every
 * change refreshes the storefront's "articles" cache tag.
 */
class ArticleController extends Controller
{
    // Shown full width at the top of the article and as its share image.
    private const COVER_MAX_WIDTH = 1600;

    public function index(Request $request): AnonymousResourceCollection
    {
        $perPage = min((int) $request->query('per_page', 25), 100) ?: 25;

        $articles = Article::query()
            ->when($request->query('q'), fn ($q, $search) => $q->where(function ($query) use ($search) {
                $query->where('title', 'like', "%{$search}%")->orWhere('slug', 'like', "%{$search}%");
            }))
            ->when(in_array($request->query('type'), Article::TYPES, true), fn ($q) => $q->where('type', $request->query('type')))
            ->when($request->query('status') === 'published', fn ($q) => $q->where('is_published', true))
            ->when($request->query('status') === 'draft', fn ($q) => $q->where('is_published', false))
            ->orderByRaw('published_at IS NULL DESC')
            ->orderByDesc('published_at')
            ->orderByDesc('id')
            ->paginate($perPage);

        return ArticleResource::collection($articles);
    }

    public function show(Article $article): ArticleDetailResource
    {
        return new ArticleDetailResource($article->load(['products' => fn ($q) => $q->with('images')]));
    }

    public function store(SaveArticleRequest $request, ImageResizer $resizer): JsonResponse
    {
        $article = DB::transaction(function () use ($request, $resizer) {
            $article = new Article;
            $this->fill($article, $request, $resizer);

            return $article;
        });

        RevalidateFrontendCache::dispatch(['articles']);

        return $this->show($article->fresh())->response()->setStatusCode(201);
    }

    public function update(SaveArticleRequest $request, Article $article, ImageResizer $resizer): ArticleDetailResource
    {
        DB::transaction(fn () => $this->fill($article, $request, $resizer));

        RevalidateFrontendCache::dispatch(['articles']);

        return $this->show($article->fresh());
    }

    public function destroy(Article $article): JsonResponse
    {
        $this->deleteCover($article);
        $article->delete();

        RevalidateFrontendCache::dispatch(['articles']);

        return response()->json(null, 204);
    }

    /**
     * A photo for inside an article's text (the editor's "Image" button):
     * stored like the covers, its URL handed back for the Markdown.
     */
    public function uploadImage(Request $request, ImageResizer $resizer): JsonResponse
    {
        $request->validate(['image' => ['required', ImageResizer::uploadRule(), 'max:8192']]);

        $url = Storage::disk(ImageResizer::defaultDisk())->url(
            $resizer->resizeAndStore($request->file('image'), 'articles/content', self::COVER_MAX_WIDTH)
        );

        return response()->json(['data' => ['url' => $url]], 201);
    }

    private function fill(Article $article, SaveArticleRequest $request, ImageResizer $resizer): void
    {
        $data = $request->validated();
        $productIds = $data['product_ids'] ?? null;
        unset($data['product_ids'], $data['cover_image'], $data['remove_cover_image']);

        if ($request->hasFile('cover_image')) {
            $this->deleteCover($article);
            $data['cover_image'] = Storage::disk(ImageResizer::defaultDisk())->url(
                $resizer->resizeAndStore($request->file('cover_image'), 'articles', self::COVER_MAX_WIDTH)
            );
        } elseif ($request->boolean('remove_cover_image')) {
            $this->deleteCover($article);
            $data['cover_image'] = null;
        }

        $article->fill($data);

        // Publishing without a date means "now"; the date stays as it was
        // on later edits, so an update doesn't move the article to the top.
        if ($article->is_published && $article->published_at === null) {
            $article->published_at = now();
        }

        $article->save();

        if ($productIds !== null) {
            $article->products()->sync(
                collect($productIds)->values()->mapWithKeys(fn ($id, $index) => [$id => ['position' => $index]])->all()
            );
        }
    }

    private function deleteCover(Article $article): void
    {
        if ($article->cover_image) {
            Storage::disk(ImageResizer::defaultDisk())->delete(ImageResizer::pathFromUrl($article->cover_image));
        }
    }
}
