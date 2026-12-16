<?php

namespace App\Http\Controllers;

use App\Http\Requests\Newsletter\SubscribeNewsletterRequest;
use App\Models\NewsletterSubscriber;

class NewsletterController extends Controller
{
    public function subscribe(SubscribeNewsletterRequest $request)
    {
        // Stored lowercase so "Jean@Mail.com" and "jean@mail.com" stay one
        // subscriber whatever the database collation, and the admin export
        // has no case-variant duplicates.
        $email = mb_strtolower(trim($request->validated('email')));

        // Idempotent on purpose: submitting an already-subscribed email
        // shouldn't reveal that fact (or error) to whoever's typing it — it
        // also transparently re-activates a previously unsubscribed address.
        $subscriber = NewsletterSubscriber::firstOrCreate(['email' => $email]);

        if ($subscriber->unsubscribed_at) {
            $subscriber->update(['unsubscribed_at' => null]);
        }

        return response()->json(['message' => 'Subscribed.'], 201);
    }
}
