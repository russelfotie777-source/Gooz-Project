<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AppPromoImage;
use App\Models\Banner;
use App\Models\Brand;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductImage;
use App\Services\ImageResizer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Pagination\LengthAwarePaginator;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;
use ZipArchive;

// Admin "Galerie médias": every image uploaded through the admin, organized
// by what it belongs to (products, banners, categories, brands, the app
// download widget), so a photo whose original copy got lost can always be
// found and downloaded again from here.
//
// Strictly read-only — nothing here deletes or changes a file.
//
// The "orphans" tab lists files still sitting on the media disk that no
// database row points at anymore: deleting a product hard-deletes its
// product_images rows (FK cascade) but never its files, so those photos
// would otherwise be unreachable from anywhere in the admin.
//
// Deliberately left out: avatars/ (customers' own photos — personal data)
// and purchase-invoices/ (accounting documents, behind manage-accounting).
class MediaLibraryController extends Controller
{
    /** Folders on the media disk this gallery is allowed to read from. */
    public const FOLDERS = ['products', 'banners', 'categories', 'brands', 'app-promo'];

    private const TYPES = ['products', 'banners', 'categories', 'brands', 'app-promo', 'orphans'];

    private const IMAGE_EXTENSIONS = ['avif', 'webp', 'jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg'];

    private const PRODUCTS_PER_PAGE = 12;

    private const ITEMS_PER_PAGE = 48;

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'type' => ['nullable', 'in:'.implode(',', self::TYPES)],
            'q' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $type = $validated['type'] ?? 'products';
        $search = trim($validated['q'] ?? '');

        $paginator = match ($type) {
            'products' => $this->products($search),
            'banners' => $this->simple(Banner::query()->whereNotNull('image'), 'image', 'title', $search, 'banners'),
            'categories' => $this->simple(Category::query()->whereNotNull('image'), 'image', 'name', $search, 'categories'),
            'brands' => $this->simple(Brand::query()->whereNotNull('logo'), 'logo', 'name', $search, 'brands'),
            'app-promo' => $this->appPromo(),
            'orphans' => $this->orphans($search, (int) ($validated['page'] ?? 1)),
        };

        return response()->json([
            'data' => $paginator->items(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'last_page' => $paginator->lastPage(),
                'per_page' => $paginator->perPage(),
                'total' => $paginator->total(),
            ],
            // Tab badges. Orphans need a full listing of the bucket, so
            // they're only counted when that tab is actually opened.
            'counts' => [
                'products' => ProductImage::query()->distinct()->count('product_id'),
                'banners' => Banner::query()->whereNotNull('image')->count(),
                'categories' => Category::query()->whereNotNull('image')->count(),
                'brands' => Brand::query()->whereNotNull('logo')->count(),
                'app-promo' => AppPromoImage::query()->count(),
            ],
        ]);
    }

    /** Downloads one file at its stored (full) quality. */
    public function download(Request $request): StreamedResponse
    {
        $path = $this->validatedPath($request->validate(['path' => ['required', 'string', 'max:500']])['path']);
        $disk = Storage::disk(ImageResizer::defaultDisk());
        abort_unless($disk->exists($path), 404, 'Fichier introuvable.');

        return $disk->download($path, basename($path));
    }

    /** Every photo of one product (full-size versions) in a single ZIP. */
    public function productZip(Product $product): BinaryFileResponse
    {
        $disk = Storage::disk(ImageResizer::defaultDisk());
        $tmp = tempnam(sys_get_temp_dir(), 'gooz-media-');
        $zip = new ZipArchive;
        abort_unless($zip->open($tmp, ZipArchive::OVERWRITE) === true, 500, 'Impossible de créer l\'archive.');

        $added = 0;
        foreach ($product->images()->orderByDesc('is_primary')->orderBy('id')->get() as $index => $image) {
            $path = ImageResizer::pathFromUrl($image->image_url);
            if (! $disk->exists($path)) {
                continue;
            }
            $zip->addFromString(sprintf('%02d-%s', $index + 1, basename($path)), $disk->get($path));
            $added++;
        }
        $zip->close();

        if ($added === 0) {
            @unlink($tmp);
            abort(404, 'Aucune image disponible pour ce produit.');
        }

        $name = Str::slug($product->name ?: 'produit-'.$product->id).'-photos.zip';

        return response()->download($tmp, $name, ['Content-Type' => 'application/zip'])->deleteFileAfterSend();
    }

    private function products(string $search): LengthAwarePaginator
    {
        $paginator = Product::query()
            ->whereHas('images')
            ->with(['images' => fn ($q) => $q->orderByDesc('is_primary')->orderBy('id'), 'images.variant'])
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->where('name', 'like', "%{$search}%")
                ->orWhere('reference', 'like', "%{$search}%")))
            ->orderByDesc('id')
            ->paginate(self::PRODUCTS_PER_PAGE);

        $paginator->through(fn (Product $product) => [
            'key' => 'product-'.$product->id,
            'title' => $product->name,
            'subtitle' => $product->reference ? 'Réf. '.$product->reference : null,
            'badge' => $product->is_active ? null : 'Inactif',
            'product_id' => $product->id,
            'images' => $product->images->map(fn (ProductImage $image) => $this->file(
                $image->image_url,
                $image->thumbnail_url ?: $image->image_url,
                collect([
                    $image->is_primary ? 'Principale' : null,
                    $image->variant ? $this->variantLabel($image->variant) : null,
                ])->filter()->implode(' · ') ?: null,
            ))->values(),
        ]);

        return $paginator;
    }

    private function simple($query, string $imageColumn, string $titleColumn, string $search, string $type): LengthAwarePaginator
    {
        $paginator = $query
            ->when($search !== '', fn ($q) => $q->where($titleColumn, 'like', "%{$search}%"))
            ->orderByDesc('id')
            ->paginate(self::ITEMS_PER_PAGE);

        $paginator->through(fn ($model) => [
            'key' => $type.'-'.$model->id,
            'title' => $model->{$titleColumn} ?: ucfirst(Str::singular($type)).' #'.$model->id,
            'subtitle' => null,
            'badge' => isset($model->is_active) && ! $model->is_active ? 'Inactif' : null,
            'images' => [$this->file($model->{$imageColumn}, $model->{$imageColumn})],
        ]);

        return $paginator;
    }

    private function appPromo(): LengthAwarePaginator
    {
        $paginator = AppPromoImage::query()->orderBy('position')->paginate(self::ITEMS_PER_PAGE);

        $paginator->through(fn (AppPromoImage $image) => [
            'key' => 'app-promo-'.$image->id,
            'title' => 'Image #'.$image->position,
            'subtitle' => null,
            'badge' => $image->is_active ? null : 'Inactif',
            'images' => [$this->file($image->image, $image->image)],
        ]);

        return $paginator;
    }

    private function orphans(string $search, int $page): LengthAwarePaginator
    {
        $diskName = ImageResizer::defaultDisk();
        $disk = Storage::disk($diskName);

        $referenced = collect()
            ->merge(ProductImage::query()->pluck('image_url'))
            ->merge(ProductImage::query()->whereNotNull('thumbnail_url')->pluck('thumbnail_url'))
            ->merge(Banner::query()->whereNotNull('image')->pluck('image'))
            ->merge(Category::query()->whereNotNull('image')->pluck('image'))
            ->merge(Brand::query()->whereNotNull('logo')->pluck('logo'))
            ->merge(AppPromoImage::query()->pluck('image'))
            ->map(fn (string $url) => ImageResizer::pathFromUrl($url, $diskName))
            ->flip();

        $files = collect(self::FOLDERS)
            ->flatMap(fn (string $folder) => $disk->allFiles($folder))
            ->filter(fn (string $path) => in_array(strtolower(pathinfo($path, PATHINFO_EXTENSION)), self::IMAGE_EXTENSIONS, true))
            ->reject(fn (string $path) => $referenced->has($path))
            ->when($search !== '', fn (Collection $files) => $files->filter(fn (string $path) => Str::contains($path, $search, true)))
            ->sort()
            ->values();

        $items = $files->forPage($page, self::ITEMS_PER_PAGE)->map(fn (string $path) => [
            'key' => 'orphan-'.$path,
            'title' => basename($path),
            'subtitle' => $this->folderLabel($path),
            'badge' => null,
            'images' => [$this->file($disk->url($path), $disk->url($path))],
        ])->values();

        return new LengthAwarePaginator($items, $files->count(), self::ITEMS_PER_PAGE, $page);
    }

    /** @return array{path: string, url: string, thumbnail_url: string, label: ?string} */
    private function file(string $url, string $thumbnailUrl, ?string $label = null): array
    {
        return [
            'path' => ImageResizer::pathFromUrl($url),
            'url' => $url,
            'thumbnail_url' => $thumbnailUrl,
            'label' => $label,
        ];
    }

    private function variantLabel($variant): string
    {
        return $variant->name ?: collect([$variant->size, $variant->color])->filter()->implode(' / ') ?: 'Variante #'.$variant->id;
    }

    /** "products/358/x.avif" → "Produit #358 (supprimé ou image remplacée)". */
    private function folderLabel(string $path): string
    {
        $segments = explode('/', $path);

        return match ($segments[0]) {
            'products' => isset($segments[2]) ? 'Produit #'.$segments[1] : 'Produits',
            'banners' => 'Bannières',
            'categories' => 'Catégories',
            'brands' => 'Marques',
            'app-promo' => 'Widget app',
            default => $segments[0],
        };
    }

    /**
     * Only relative paths inside the gallery's own folders — never "..",
     * absolute paths or anything else on the disk (avatars, invoices, ...).
     */
    private function validatedPath(string $path): string
    {
        $path = ltrim($path, '/');
        $folder = Str::before($path, '/');

        abort_if(
            Str::contains($path, ['..', '\\', "\0"]) || ! in_array($folder, self::FOLDERS, true) || $folder === $path,
            422,
            'Chemin de fichier invalide.'
        );

        return $path;
    }
}
