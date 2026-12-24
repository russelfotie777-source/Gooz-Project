<?php

namespace App\Http\Controllers;

use App\Http\Requests\Product\StoreProductRequest;
use App\Http\Requests\Product\UpdateProductRequest;
use App\Http\Resources\ProductCardResource;
use App\Http\Resources\ProductResource;
use App\Jobs\RevalidateFrontendCache;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\ProductView;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Collection;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

class ProductController extends Controller
{
    // best_sellers isn't a column — it ranks by total quantity ordered
    // (order_items), same aggregate as HomepageSectionController's
    // best_sellers strategy. Used by the homepage "Meilleures ventes" row.
    // most_viewed ranks by product page views over the last 30 days
    // ("Produits populaires"); discount by the deepest promo among a
    // product's variants ("Méga offres").
    private const SORTABLE_COLUMNS = ['created_at', 'base_price', 'name', 'best_sellers', 'most_viewed', 'discount'];

    private const POPULARITY_WINDOW_DAYS = 30;

    /**
     * Display a listing of the resource.
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        // Pricing lives on variants now, so filters/sorts that used to touch
        // products.base_price go through the variants relation instead.
        // with_stock=1: each product's and variant's stock_quantity too, as
        // the product page has it — for the Google Merchant Center feed
        // (frontend app/feeds/google-merchant.xml), which needs every
        // variant's availability without fetching 340 product pages. Off by
        // default: the catalogue grids don't show stock.
        $withStock = $request->boolean('with_stock');
        $card = $this->wantsCards($request);

        $query = Product::query()
            ->with($card ? self::cardRelations() : [
                'brand',
                'categories',
                'images',
                'variants' => fn ($q) => $withStock
                    ? $q->where('is_active', true)->with('stocks')
                    : $q->where('is_active', true),
                ...($withStock ? ['stocks'] : []),
            ])
            ->visibleToShoppers();

        if ($card) {
            // Only what a card shows — and just the start of the long
            // description, which can run to several KB per product.
            $query->select(self::CARD_COLUMNS)
                ->selectRaw('SUBSTR(products.description, 1, 400) as description')
                ->selectRaw('SUBSTR(products.description_en, 1, 400) as description_en');
        }

        // ?ids[]=…: several given products in one request (the storefront's
        // "recently viewed" and "for you" rows used to fetch them one by one).
        if ($ids = $request->query('ids')) {
            $ids = array_slice(array_filter(array_map('intval', (array) $ids)), 0, 100);
            $query->whereIn('products.id', $ids === [] ? [0] : $ids);
        }

        if ($categoryId = $request->query('category_id')) {
            $query->whereHas('categories', fn ($q) => $q->whereIn('categories.id', (array) $categoryId));
        }

        if ($brandId = $request->query('brand_id')) {
            $query->whereIn('brand_id', (array) $brandId);
        }

        if ($request->boolean('is_promotion', false)) {
            $query->whereHas('variants', fn ($q) => $q->where('is_promotion', true));
        }

        if ($search = trim((string) $request->query('q', ''))) {
            $query = $this->applySearch($query, $search);
        }

        if ($minPrice = $request->query('min_price')) {
            $query->whereHas('variants', fn ($q) => $q->where('base_price', '>=', $minPrice));
        }

        if ($maxPrice = $request->query('max_price')) {
            $query->whereHas('variants', fn ($q) => $q->where('base_price', '<=', $maxPrice));
        }

        if ($color = $request->query('color')) {
            $query->whereHas('variants', fn ($q) => $q->whereIn('color', (array) $color));
        }

        $sortBy = in_array($request->query('sort_by'), self::SORTABLE_COLUMNS, true)
            ? $request->query('sort_by')
            : 'created_at';
        $sortDir = $request->query('sort_dir') === 'asc' ? 'asc' : 'desc';

        if ($sortBy === 'best_sellers') {
            $query->withSum('orderItems as sold_quantity', 'quantity')
                ->orderBy('sold_quantity', $sortDir)
                ->orderBy('created_at', 'desc');
        } elseif ($sortBy === 'most_viewed') {
            $query->withCount(['views as recent_views' => fn ($q) => $q->where(
                'created_at',
                '>=',
                now()->subDays(self::POPULARITY_WINDOW_DAYS)
            )])
                ->orderBy('recent_views', $sortDir)
                ->orderBy('created_at', 'desc');
        } elseif ($sortBy === 'discount') {
            // Deepest promo ratio among the product's active promo variants;
            // products with no promo sort last (NULL) in either direction.
            // CAST ... AS REAL forces floating-point division — without it,
            // SQLite's NUMERIC column affinity stores round decimal values
            // (e.g. 10000.00) as plain integers, and "/" between two SQLite
            // integers truncates to 0, silently breaking this sort under the
            // test suite's SQLite connection (MySQL's DECIMAL/DECIMAL
            // division doesn't have this issue, but the cast is harmless
            // there too).
            $query->addSelect(['max_discount' => ProductVariant::query()
                ->selectRaw('MAX((CAST(base_price AS REAL) - promo_price) / base_price)')
                ->whereColumn('product_variants.product_id', 'products.id')
                ->where('is_promotion', true)
                ->where('is_active', true)
                ->whereNotNull('promo_price')
                ->where('base_price', '>', 0),
            ])
                ->orderByRaw('max_discount IS NULL')
                ->orderBy('max_discount', $sortDir)
                ->orderBy('created_at', 'desc');
        } elseif ($sortBy === 'base_price') {
            // min_price (products.min_price) is kept in sync by
            // ProductVariantObserver — sorts on an indexed column instead of
            // a correlated subquery per row (performance audit finding).
            $query->orderBy('min_price', $sortDir);
        } else {
            $query->orderBy($sortBy, $sortDir);
        }

        // The homepage catalogue and category pages fetch once and filter/sort
        // client-side rather than re-querying per filter change — a cap this
        // low silently hid anything past it, even for filters that otherwise
        // matched more products. 200 comfortably covers the current catalogue
        // size; a true server-driven paginated catalogue is the real fix once
        // the product count grows enough for that to matter.
        $perPage = min((int) $request->query('per_page', 15), 200) ?: 15;

        $page = $query->paginate($perPage);

        return $card ? ProductCardResource::collection($page) : ProductResource::collection($page);
    }

    /**
     * ?fields=card — the lean list for catalogue cards (ProductCardResource).
     * Opt-in: the mobile app and the Merchant Center feed still get the
     * full products by default.
     */
    private function wantsCards(Request $request): bool
    {
        return $request->query('fields') === 'card';
    }

    private const CARD_COLUMNS = [
        'products.id', 'products.name', 'products.name_en', 'products.slug', 'products.reference',
        'products.is_active', 'products.brand_id', 'products.created_at', 'products.updated_at',
    ];

    private static function cardRelations(): array
    {
        return [
            'brand:id,name,slug,logo',
            'categories:id,name,name_en,slug',
            'images:id,product_id,image_url,thumbnail_url,is_primary,alt_text,product_variant_id',
            'variants' => fn ($q) => $q->where('is_active', true)->select([
                'id', 'product_id', 'name', 'size', 'color', 'material',
                'base_price', 'promo_price', 'is_promotion', 'barcode', 'is_active',
            ]),
        ];
    }

    // Words this short/common carry no search intent on their own (e.g. "de"
    // in "testeur de camera") but still literally appear as a substring in
    // plenty of unrelated product names ("baie de brassage"), so letting
    // them participate in the OR-based "loose" tier below surfaced
    // completely unrelated products whenever the real keywords matched
    // nothing. Filtered out before matching; kept only as a last resort if
    // every word in the query happens to be one of these.
    private const STOPWORDS = [
        'de', 'du', 'des', 'la', 'le', 'les', 'un', 'une', 'et', 'ou', 'pour',
        'avec', 'dans', 'sur', 'par', 'au', 'aux', 'en', 'est', 'ce', 'ces',
        'the', 'a', 'an', 'of', 'for', 'and', 'or', 'in', 'on', 'with', 'by', 'to',
    ];

    private function significantWords(array $words): array
    {
        $filtered = array_values(array_filter(
            $words,
            fn (string $word) => ! in_array(mb_strtolower($word), self::STOPWORDS, true)
        ));

        return $filtered === [] ? $words : $filtered;
    }

    /**
     * Tiered so a typo or a reordered/partial query still surfaces
     * something instead of an empty results page — the old behaviour was a
     * single "%{$search}%" LIKE against the whole string, which missed
     * "tenda routeur" matching "Routeur WiFi 6 Tenda TX3" (wrong order) and
     * obviously missed any misspelled word entirely.
     *
     *   1. Every word present (any order) in name/reference — the common
     *      case, and the most precise.
     *   2. Any word present — covers a typo in one word of a multi-word
     *      query, or the words just not all being on the product.
     *   3. Nothing matched even loosely (likely a single misspelled word) —
     *      rank a bounded candidate pool by string similarity to the raw
     *      query and keep only the reasonably close ones.
     *
     * Each tier only runs if the previous one came back empty, so the
     * common case (tier 1 matches) pays for exactly one extra exists()
     * check, not three full queries.
     */
    private function applySearch(Builder $query, string $search): Builder
    {
        $words = preg_split('/\s+/', $search, -1, PREG_SPLIT_NO_EMPTY);
        if ($words === [] || $words === false) {
            return $query;
        }

        $words = $this->significantWords($words);

        $matchField = function (Builder $q, string $word) {
            $q->where('name', 'like', "%{$word}%")
                ->orWhere('name_en', 'like', "%{$word}%")
                ->orWhere('reference', 'like', "%{$word}%");
        };

        $strict = $query->clone()->where(function (Builder $q) use ($words, $matchField) {
            foreach ($words as $word) {
                $q->where(fn (Builder $q2) => $matchField($q2, $word));
            }
        });

        if ($strict->clone()->exists()) {
            return $strict;
        }

        $loose = $query->clone()->where(function (Builder $q) use ($words, $matchField) {
            foreach ($words as $word) {
                $q->orWhere(fn (Builder $q2) => $matchField($q2, $word));
            }
        });

        if ($loose->clone()->exists()) {
            return $loose;
        }

        return $this->fuzzySearch($query, $words);
    }

    // Levenshtein-based ratio, not similar_text(): similar_text() rewards
    // any shared letters regardless of position, so e.g. "camera" vs
    // "armoire" (both contain a/r/m/e) scored 46% — well above the old 40%
    // threshold — despite having nothing to do with each other. Edit
    // distance only scores high when one word is genuinely a near-miss
    // typo of the other, which is the actual case this tier exists for.
    // 500 candidates keeps this bounded regardless of catalogue size — only
    // reached when tiers 1 and 2 above found nothing.
    private const FUZZY_CANDIDATE_LIMIT = 500;

    private const FUZZY_MIN_PERCENT = 60.0;

    private function fuzzySearch(Builder $query, array $words): Builder
    {
        $queryWords = array_map('mb_strtolower', $words);

        $matchingIds = $query->clone()
            ->limit(self::FUZZY_CANDIDATE_LIMIT)
            ->get(['id', 'name'])
            ->map(function ($product) use ($queryWords) {
                $nameWords = preg_split('/\s+/', mb_strtolower($product->name), -1, PREG_SPLIT_NO_EMPTY) ?: [];

                // Best per-word similarity, not the whole strings against
                // each other — a short mistyped word compared against an
                // entire (much longer) product name always scores low on
                // length alone, even when it's one letter off from a word
                // that's actually in that name.
                $best = 0.0;
                foreach ($queryWords as $queryWord) {
                    foreach ($nameWords as $nameWord) {
                        $best = max($best, $this->levenshteinPercent($queryWord, $nameWord));
                    }
                }

                return ['id' => $product->id, 'percent' => $best];
            })
            ->filter(fn (array $row) => $row['percent'] >= self::FUZZY_MIN_PERCENT)
            ->sortByDesc('percent')
            ->pluck('id');

        if ($matchingIds->isEmpty()) {
            // whereIn('id', []) would otherwise match everything (an empty
            // IN-list has no restricting effect in the query builder here),
            // the opposite of "nothing close enough was found".
            return $query->whereRaw('1 = 0');
        }

        // index() always appends its own ->orderBy($sortBy, ...) after this
        // returns — relevance has to win over that, not just tiebreak it,
        // or the closest match could get buried under newer/pricier
        // products that matched less well. FIELD() gives every id here a
        // distinct rank, so that later orderBy never has a tie left to
        // decide and is effectively a no-op.
        return $query->whereIn('id', $matchingIds)
            ->orderByRaw('FIELD(id, '.$matchingIds->implode(',').')');
    }

    // PHP's levenshtein() only compares bytes, which miscounts any accented
    // character (é, à, ê, …) in a UTF-8 string as several — this product
    // catalogue is in French, so that's not an edge case. mb_str_split
    // compares actual characters instead.
    private function levenshteinPercent(string $a, string $b): float
    {
        $a = mb_str_split($a);
        $b = mb_str_split($b);
        $lenA = count($a);
        $lenB = count($b);
        $maxLen = max($lenA, $lenB);

        if ($maxLen === 0) {
            return 100.0;
        }

        $previousRow = range(0, $lenB);

        for ($i = 1; $i <= $lenA; $i++) {
            $currentRow = [$i];

            for ($j = 1; $j <= $lenB; $j++) {
                $cost = $a[$i - 1] === $b[$j - 1] ? 0 : 1;
                $currentRow[$j] = min(
                    $previousRow[$j] + 1,
                    $currentRow[$j - 1] + 1,
                    $previousRow[$j - 1] + $cost
                );
            }

            $previousRow = $currentRow;
        }

        $distance = $previousRow[$lenB];

        return (1 - $distance / $maxLen) * 100;
    }

    /**
     * Store a newly created resource in storage.
     */
    public function store(StoreProductRequest $request): ProductResource
    {
        $data = $request->validated();
        $categoryIds = $data['category_ids'];
        unset($data['category_ids']);

        $product = Product::create($data);
        $product->categories()->sync($categoryIds);

        RevalidateFrontendCache::dispatch(['products']);

        return new ProductResource($product->fresh(['brand', 'categories']));
    }

    /**
     * Every product shoppers can see, as id + slug only. The storefront's
     * proxy (frontend lib/catalogGuard.ts) checks product URLs against this
     * list in memory — a real 404 for a removed product, a 308 to the
     * current slug — instead of asking the API about each product page on
     * its first visit, which held that page up by a full API round trip.
     */
    public function slugs(): JsonResponse
    {
        $products = Product::query()->visibleToShoppers()->orderBy('id')->get(['id', 'slug']);

        return response()->json([
            'data' => $products->map(fn (Product $product) => ['id' => $product->id, 'slug' => $product->slug])->values(),
        ]);
    }

    /**
     * Display the specified resource.
     */
    public function show(Product $product): ProductResource
    {
        if (! $product->isVisibleToShoppers()) {
            throw new NotFoundHttpException;
        }

        $product->load([
            'brand',
            'categories',
            'images',
            'variants' => fn ($q) => $q->where('is_active', true)->with(['images', 'stocks']),
            'stocks',
        ]);

        return new ProductResource($product);
    }

    /**
     * "Souvent acheté aussi" — products that actually co-occurred with this
     * one in past orders, ranked by how often, with same-category products
     * filling in any remainder. The co-purchase signal is real but this
     * catalogue's order history is still thin, so leaning on it alone would
     * leave the section empty for most products; the fallback keeps it
     * useful regardless of how much order history exists yet.
     */
    public function related(Request $request, Product $product): AnonymousResourceCollection
    {
        $limit = 8;

        $orderIds = OrderItem::where('product_id', $product->id)
            ->whereHas('order', fn ($q) => $q->where('status', '!=', 'annulée'))
            ->pluck('order_id');

        $coPurchasedIds = OrderItem::whereIn('order_id', $orderIds)
            ->where('product_id', '!=', $product->id)
            ->select('product_id')
            ->selectRaw('COUNT(*) as frequency')
            ->groupBy('product_id')
            ->orderByDesc('frequency')
            ->limit($limit)
            ->pluck('product_id');

        return $this->productList($request, $this->withCategoryFallback($product, $coPurchasedIds, $limit));
    }

    /**
     * "Les clients ont aussi consulté" — same idea as related() above, but
     * off ProductView instead of OrderItem: products that showed up in the
     * same anonymous browsing session as this one (see trackView() below),
     * not just the same order. A much weaker signal needs much less data to
     * say something, so this fills in with the category fallback just as
     * readily.
     */
    public function alsoViewed(Request $request, Product $product): AnonymousResourceCollection
    {
        $limit = 8;

        $sessionTokens = ProductView::where('product_id', $product->id)->pluck('session_token');

        $coViewedIds = ProductView::whereIn('session_token', $sessionTokens)
            ->where('product_id', '!=', $product->id)
            ->select('product_id')
            ->selectRaw('COUNT(DISTINCT session_token) as frequency')
            ->groupBy('product_id')
            ->orderByDesc('frequency')
            ->limit($limit)
            ->pluck('product_id');

        return $this->productList($request, $this->withCategoryFallback($product, $coViewedIds, $limit));
    }

    /**
     * Records that this anonymous browsing session viewed this product —
     * the raw signal alsoViewed() above correlates. session_token is a
     * client-generated id (sessionStorage, see lib/productView.ts), not
     * tied to any account; (product_id, session_token) is unique, so a page
     * refresh or a second visit in the same tab just no-ops instead of
     * inflating the count.
     */
    public function trackView(Request $request, Product $product): Response
    {
        $sessionToken = $request->validate([
            'session_token' => ['required', 'string', 'max:100'],
        ])['session_token'];

        ProductView::firstOrCreate([
            'product_id' => $product->id,
            'session_token' => $sessionToken,
        ], [
            'created_at' => now(),
        ]);

        return response()->noContent();
    }

    private function productList(Request $request, Collection $products): AnonymousResourceCollection
    {
        return $this->wantsCards($request)
            ? ProductCardResource::collection($products)
            : ProductResource::collection($products);
    }

    /**
     * Shared by related() and alsoViewed(): load the given (already-ranked)
     * product ids, preserving that rank, then top up with same-category
     * products — excluding $product itself and whatever's already in the
     * list — whenever the co-occurrence signal alone doesn't reach $limit.
     */
    private function withCategoryFallback(Product $product, Collection $rankedIds, int $limit): Collection
    {
        $products = Product::whereIn('id', $rankedIds)
            ->visibleToShoppers()
            ->with(['brand', 'categories', 'images', 'variants' => fn ($q) => $q->where('is_active', true)])
            ->get()
            ->sortBy(fn ($p) => $rankedIds->search($p->id))
            ->values();

        if ($products->count() < $limit) {
            $excludeIds = $products->pluck('id')->push($product->id);
            $categoryIds = $product->categories()->pluck('categories.id');

            $fallback = Product::visibleToShoppers()
                ->whereHas('categories', fn ($q) => $q->whereIn('categories.id', $categoryIds))
                ->whereNotIn('id', $excludeIds)
                ->with(['brand', 'categories', 'images', 'variants' => fn ($q) => $q->where('is_active', true)])
                ->latest()
                ->limit($limit - $products->count())
                ->get();

            $products = $products->concat($fallback);
        }

        return $products;
    }

    /**
     * Update the specified resource in storage.
     */
    public function update(UpdateProductRequest $request, Product $product): ProductResource
    {
        $data = $request->validated();

        if (array_key_exists('category_ids', $data)) {
            $product->categories()->sync($data['category_ids']);
            unset($data['category_ids']);
        }

        $product->update($data);

        RevalidateFrontendCache::dispatch(['products']);

        return new ProductResource($product->fresh(['brand', 'categories']));
    }

    /**
     * Remove the specified resource from storage.
     */
    public function destroy(Product $product)
    {
        try {
            $product->delete();

            RevalidateFrontendCache::dispatch(['products']);
        } catch (QueryException $e) {
            // SQLSTATE 23000 here is the inventory_ledgers/stock_adjustment_lines
            // RESTRICT foreign key — any product with real stock history (virtually
            // every product actually sold/received) can't be hard-deleted by design.
            // The "Désactiver" toggle (is_active) is the intended way to retire it.
            if ($e->getCode() === '23000') {
                return response()->json([
                    'message' => 'Ce produit a un historique de stock (ventes, réceptions, ajustements) et ne peut pas être supprimé. Désactivez-le à la place pour le retirer du catalogue.',
                ], 409);
            }

            throw $e;
        }

        return response()->json(null, 204);
    }
}
