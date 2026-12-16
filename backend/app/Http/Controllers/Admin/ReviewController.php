<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\ReviewResource;
use App\Jobs\RevalidateFrontendCache;
use App\Models\Review;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

class ReviewController extends Controller
{
    /** Reviews waiting for moderation, newest first (admin "Avis clients" page). */
    public function index(): AnonymousResourceCollection
    {
        $reviews = Review::query()
            ->where('is_approved', false)
            ->with(['user', 'product:id,name,slug'])
            ->latest()
            ->latest('id')
            ->paginate(20);

        return ReviewResource::collection($reviews);
    }

    public function approve(Review $review): ReviewResource
    {
        $review->update(['is_approved' => true]);

        // The product page caches its reviews (frontend taggedCache
        // "reviews"): without this the approved review could take a long
        // while to show up on the site.
        RevalidateFrontendCache::dispatch(['reviews']);

        return new ReviewResource($review->load(['user', 'product:id,name,slug']));
    }

    public function destroy(Review $review)
    {
        $wasPublished = $review->is_approved;
        $review->delete();

        if ($wasPublished) {
            RevalidateFrontendCache::dispatch(['reviews']);
        }

        return response()->json(null, 204);
    }
}
