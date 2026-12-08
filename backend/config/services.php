<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'enkap' => [
        // Maviance's e-commerce payment gateway (WSO2-fronted OAuth2 API,
        // distinct from the older Smobilpay S3P agent API). See
        // App\Services\Enkap\EnkapClient / EnkapPaymentService.
        //
        // The WSO2 devportal's own OpenAPI export is misleading here (it
        // advertises host "api.enkap-staging.maviance.info" + basePath
        // "/payment/v1" for both environments) — confirmed against the real
        // camoo/enkap-oauth SDK (the one Maviance's own WooCommerce plugin
        // ships) and live-tested end to end: LIVE and SANDBOX are different
        // hosts, and every resource path (other than /token) is actually
        // prefixed with /purchase/v1.2, not /payment/v1. See
        // EnkapClient::API_PREFIX.
        'sandbox' => (bool) env('ENKAP_SANDBOX', false),
        'live_url' => env('ENKAP_LIVE_URL', 'https://api-v2.enkap.cm'),
        'sandbox_url' => env('ENKAP_SANDBOX_URL', 'https://api.enkap-staging.maviance.info'),
        'consumer_key' => env('ENKAP_CONSUMER_KEY'),
        'consumer_secret' => env('ENKAP_CONSUMER_SECRET'),
        // Value for the required x-dev-smobilpal-merchant header on order
        // creation — confirmed working: "itechservicessarl".
        'merchant_username' => env('ENKAP_MERCHANT_USERNAME'),
        // Configured merchant-wide on Enkap's side (not sent per-request),
        // but we still need them locally to build the routes they point to.
        'notification_url' => env('ENKAP_NOTIFICATION_URL'),
        'return_url' => env('ENKAP_RETURN_URL'),
        // Enkap doesn't sign its webhook calls (no HMAC/secret header to
        // verify against), so this is the substitute: a long random value
        // appended as ?token=... on the notification URL registered in
        // Maviance's merchant portal — e.g.
        // https://shopitech.com/api/v1/webhooks/enkap?token=<this value>.
        // See EnkapWebhookController::handle().
        'webhook_token' => env('ENKAP_WEBHOOK_TOKEN'),
    ],

    // See App\Jobs\RevalidateFrontendCache / frontend's app/api/revalidate/
    // route.ts. frontend_url reuses FRONTEND_URL (already set for
    // ResetPasswordNotification's reset link) rather than a second env var
    // for the same host.
    'campay' => [
        // Campay (campay.net) — second payment aggregator next to Enkap, the
        // active one being chosen in the admin (see PaymentGatewayManager).
        // Docs: https://documenter.getpostman.com/view/2391374/T1LV8PVA
        // Mobile money goes through POST /collect/ (the confirmation prompt
        // is pushed straight to the shopper's phone, no redirect); cards can
        // only go through Campay's hosted payment page (/get_payment_link/).
        'sandbox' => (bool) env('CAMPAY_SANDBOX', true),
        'live_url' => env('CAMPAY_LIVE_URL', 'https://www.campay.net/api'),
        'sandbox_url' => env('CAMPAY_SANDBOX_URL', 'https://demo.campay.net/api'),
        // "APP KEYS" of the application registered on Campay: the API
        // username/password (exchanged for a temporary token, cached), or a
        // permanent access token — either is enough.
        'username' => env('CAMPAY_USERNAME'),
        'password' => env('CAMPAY_PASSWORD'),
        'permanent_token' => env('CAMPAY_PERMANENT_TOKEN'),
        // "Webhook key" of the application: Campay signs every callback with
        // it (JWT, HS256) — see CampayWebhookController.
        'webhook_key' => env('CAMPAY_WEBHOOK_KEY'),
        // Where Campay's card payment page sends the shopper back; the order
        // reference is appended. Defaults to the frontend's own return page.
        'return_url' => env('CAMPAY_RETURN_URL'),
    ],

    'payments' => [
        // For this many minutes after a transaction is started, it counts as
        // still in progress: a retry won't start a second one beside it (the
        // shopper could confirm both and be charged twice), and re-submitting
        // the checkout hands back the same order. Past that, a transaction
        // the aggregator still reports pending is treated as abandoned — it
        // stays tracked, so money that still arrives for it is not lost.
        'retry_lock_minutes' => (int) env('PAYMENT_RETRY_LOCK_MINUTES', 5),
        // An online order not paid this many minutes after its last payment
        // activity is cancelled once its aggregator confirms no money
        // arrived, and its stock put back on sale (orders:expire-unpaid,
        // every 5 minutes) — the shopper's items stay in their cart. Longer
        // while the payment is still pending with its aggregator (a payment
        // page left open, a card check, a wallet being topped up), shorter
        // once it failed or never started. Never shorter than
        // retry_lock_minutes; 0 = never.
        'unpaid_order_ttl_minutes' => (int) env('PAYMENT_UNPAID_ORDER_TTL_MINUTES', 45),
        'failed_order_ttl_minutes' => (int) env('PAYMENT_FAILED_ORDER_TTL_MINUTES', 20),
        // The shopper is reminded this many minutes before their order
        // expires, with a link to pay (0 = no reminder).
        'expiry_reminder_minutes' => (int) env('PAYMENT_EXPIRY_REMINDER_MINUTES', 10),
        // How far back payments:reconcile (every 5 minutes) re-checks
        // pending payments with their aggregator — webhooks can be lost.
        'reconcile_window_hours' => (int) env('PAYMENT_RECONCILE_WINDOW_HOURS', 48),
    ],

    'revalidate' => [
        'frontend_url' => env('FRONTEND_URL', 'http://localhost:3000'),
        'secret' => env('REVALIDATE_SECRET'),
    ],

    'firebase' => [
        // Service account JSON downloaded from Firebase Console > Project
        // Settings > Service Accounts > Generate new private key. Used to
        // sign the OAuth2 JWT-bearer assertion for FCM's HTTP v1 API — see
        // App\Services\FirebaseMessaging. Not web-accessible: lives under
        // storage/app, which Laravel never serves directly.
        'credentials' => env('FIREBASE_CREDENTIALS', storage_path('app/firebase/service-account.json')),
    ],

];
