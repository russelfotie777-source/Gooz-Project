<?php

namespace App\Http\Controllers;

use App\Http\Resources\BrandWithIntroResource;
use App\Models\Brand;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Cache;

class BrandController extends Controller
{
    // Changes only through the admin panel (Admin\BrandController), which
    // forgets this key on every create/update/delete.
    // v2: entries now carry description_en.
    public const CACHE_KEY = 'public:brands:v2';

    public function index(): AnonymousResourceCollection
    {
        // Array, not the Collection itself — see CategoryController::index()
        // for why (unserializing cached Eloquent models can hit a class-
        // loading timing issue).
        $brands = Brand::hydrate(
            Cache::remember(
                self::CACHE_KEY,
                3600,
                fn () => Brand::query()->where('is_active', true)->get()->toArray()
            )
        );

        return BrandWithIntroResource::collection($brands);
    }

    public function show(Brand $brand): BrandWithIntroResource
    {
        return new BrandWithIntroResource($brand);
    }
}
