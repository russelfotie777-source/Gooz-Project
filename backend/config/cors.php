<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Cross-Origin Resource Sharing (CORS) Configuration
    |--------------------------------------------------------------------------
    |
    | Here you may configure your settings for cross-origin resource sharing
    | or "CORS". This determines what cross-origin operations may execute
    | in web browsers. You are free to adjust these settings as needed.
    |
    | To learn more: https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS
    |
    */

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    /*
    | Only the PWA's own origins may call the API from a browser. This has
    | no effect on the packaged mobile app (Capacitor/TWA) — CORS is a
    | browser-only mechanism, native HTTP requests aren't subject to it.
    | Add the production domain to CORS_ALLOWED_ORIGINS in .env once known.
    */
    'allowed_origins' => array_filter(explode(',', env('CORS_ALLOWED_ORIGINS', 'http://localhost:3000,http://127.0.0.1:3000'))),

    /*
    | Local-only: testing the PWA on a real phone goes through a devtunnels
    | forward of the Next.js dev server, whose subdomain is random and
    | changes every tunnel session — listing it by exact origin in
    | CORS_ALLOWED_ORIGINS would mean editing .env every time. Matched by
    | pattern instead, and only when APP_ENV is local/testing so production
    | never trusts an arbitrary *.devtunnels.ms origin.
    */
    'allowed_origins_patterns' => in_array(env('APP_ENV', 'production'), ['local', 'testing'], true)
        ? ['#^https://.*\.devtunnels\.ms$#']
        : [],

    'allowed_headers' => ['*'],

    // Lets the admin read the filename of a download (Galerie médias:
    // images and per-product ZIPs) from a cross-origin response.
    'exposed_headers' => ['Content-Disposition'],

    'max_age' => 0,

    'supports_credentials' => false,

];
