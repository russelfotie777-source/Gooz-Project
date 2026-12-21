<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\Banner\StoreBannerRequest;
use App\Http\Requests\Banner\UpdateBannerRequest;
use App\Http\Resources\BannerResource;
use App\Jobs\RevalidateFrontendCache;
use App\Models\Banner;
use App\Services\ImageResizer;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

class BannerController extends Controller
{
    // Hero banners are full-bleed, so they get more headroom than a
    // category/brand thumbnail — see the performance audit's #1 finding.
    private const IMAGE_MAX_WIDTH = 1600;

    // Uploaded banner files live under this prefix. Anything else (the
    // banners imported from the old hardcoded frontend, which point at the
    // bucket's static/ assets or at the site's own /images/) is shared with
    // other pages and must never be deleted from here.
    private const UPLOAD_DIR = 'banners';

    public function index(): AnonymousResourceCollection
    {
        $banners = Banner::query()->with('product')->orderBy('position')->get();

        return BannerResource::collection($banners);
    }

    public function show(Banner $banner): BannerResource
    {
        return new BannerResource($banner->load('product'));
    }

    public function store(StoreBannerRequest $request, ImageResizer $resizer): BannerResource
    {
        $data = $request->validated();

        $data['image'] = $this->storeImage($request->file('image'), $resizer);
        $data['mobile_image'] = $request->hasFile('mobile_image')
            ? $this->storeImage($request->file('mobile_image'), $resizer)
            : null;
        $data = $this->clearUnusedLink($data);
        $data['position'] = ((int) Banner::max('position')) + 1;

        $banner = Banner::create($data);

        RevalidateFrontendCache::dispatch(['banners']);

        return new BannerResource($banner->fresh('product'));
    }

    public function update(UpdateBannerRequest $request, Banner $banner, ImageResizer $resizer): BannerResource
    {
        $data = $request->validated();
        unset($data['remove_mobile_image']);

        if ($request->hasFile('image')) {
            $this->deleteFile($banner->image);
            $data['image'] = $this->storeImage($request->file('image'), $resizer);
        } else {
            // No new file in this request: never let the "image" key here
            // (validated as null when absent) wipe out the existing image.
            unset($data['image']);
        }

        if ($request->hasFile('mobile_image')) {
            $this->deleteFile($banner->mobile_image);
            $data['mobile_image'] = $this->storeImage($request->file('mobile_image'), $resizer);
        } elseif ($request->boolean('remove_mobile_image')) {
            $this->deleteFile($banner->mobile_image);
            $data['mobile_image'] = null;
        } else {
            unset($data['mobile_image']);
        }

        if (array_key_exists('link_type', $data)) {
            $data = $this->clearUnusedLink($data);
        }

        $banner->update($data);

        RevalidateFrontendCache::dispatch(['banners']);

        return new BannerResource($banner->fresh('product'));
    }

    public function destroy(Banner $banner)
    {
        $this->deleteFile($banner->image);
        $this->deleteFile($banner->mobile_image);

        $banner->delete();

        RevalidateFrontendCache::dispatch(['banners']);

        return response()->json(null, 204);
    }

    /**
     * Stores an uploaded banner image and returns its public URL. GIFs are
     * stored exactly as uploaded: re-encoding them through GD would keep
     * only the first frame and kill the animation.
     */
    private function storeImage(UploadedFile $file, ImageResizer $resizer): string
    {
        $disk = Storage::disk(ImageResizer::defaultDisk());

        if ($file->getMimeType() === 'image/gif') {
            $path = self::UPLOAD_DIR.'/'.Str::random(40).'.gif';
            $disk->put($path, $file->getContent());
        } else {
            $path = $resizer->resizeAndStore($file, self::UPLOAD_DIR, self::IMAGE_MAX_WIDTH);
        }

        return $disk->url($path);
    }

    /** Only the field matching the link type is kept. */
    private function clearUnusedLink(array $data): array
    {
        $type = $data['link_type'] ?? null;

        if ($type !== 'product') {
            $data['product_id'] = null;
        }
        if (! in_array($type, ['external', 'internal'], true)) {
            $data['link_url'] = null;
        }

        return $data;
    }

    private function deleteFile(?string $url): void
    {
        if (! $url) {
            return;
        }

        $path = ImageResizer::pathFromUrl($url);

        if (Str::startsWith($path, self::UPLOAD_DIR.'/')) {
            Storage::disk(ImageResizer::defaultDisk())->delete($path);
        }
    }
}
