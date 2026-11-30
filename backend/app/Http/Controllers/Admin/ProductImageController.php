<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\ProductImage\StoreProductImageRequest;
use App\Http\Requests\ProductImage\UpdateProductImageRequest;
use App\Http\Resources\ProductImageResource;
use App\Jobs\RevalidateFrontendCache;
use App\Models\Product;
use App\Models\ProductImage;
use App\Services\ImageResizer;
use Illuminate\Support\Facades\Storage;

class ProductImageController extends Controller
{
    // Grid cards and the detail gallery need very different sizes — storing
    // both up front avoids ever serving the 1200px version into a 400px
    // card slot (see the performance audit's #1 finding).
    private const THUMBNAIL_MAX_WIDTH = 400;

    private const DETAIL_MAX_WIDTH = 1200;

    public function store(StoreProductImageRequest $request, Product $product, ImageResizer $resizer): ProductImageResource
    {
        $dir = "products/{$product->id}";
        $file = $request->file('image');

        $detailPath = $resizer->resizeAndStore($file, $dir, self::DETAIL_MAX_WIDTH);
        $thumbnailPath = $resizer->resizeAndStore($file, $dir, self::THUMBNAIL_MAX_WIDTH);

        if ($request->boolean('is_primary')) {
            $product->images()->update(['is_primary' => false]);
        }

        $image = $product->images()->create([
            'product_variant_id' => $request->validated('product_variant_id'),
            'image_url' => Storage::disk(ImageResizer::defaultDisk())->url($detailPath),
            'thumbnail_url' => Storage::disk(ImageResizer::defaultDisk())->url($thumbnailPath),
            'is_primary' => $request->boolean('is_primary'),
            'alt_text' => $request->validated('alt_text'),
        ]);

        // Product cards are served from the frontend's cached "products"
        // fetches — without this, a new photo only showed up once that
        // cache happened to refresh on its own.
        RevalidateFrontendCache::dispatch(['products']);

        return new ProductImageResource($image);
    }

    // Lets an admin fix an alt text typo or swap which photo is primary
    // without deleting and re-uploading the file itself.
    public function update(UpdateProductImageRequest $request, ProductImage $image): ProductImageResource
    {
        $data = $request->validated();

        if ($request->boolean('is_primary')) {
            $image->product->images()->update(['is_primary' => false]);
        }

        $image->update($data);

        RevalidateFrontendCache::dispatch(['products']);

        return new ProductImageResource($image->fresh());
    }

    public function destroy(ProductImage $image)
    {
        Storage::disk(ImageResizer::defaultDisk())->delete(ImageResizer::pathFromUrl($image->image_url));

        if ($image->thumbnail_url) {
            Storage::disk(ImageResizer::defaultDisk())->delete(ImageResizer::pathFromUrl($image->thumbnail_url));
        }

        $image->delete();

        RevalidateFrontendCache::dispatch(['products']);

        return response()->json(null, 204);
    }
}
