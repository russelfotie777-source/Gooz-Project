<?php

// Proxies (load balancer, CDN, reverse proxy) allowed to tell Laravel the
// real client IP through X-Forwarded-For. Without it, behind a proxy every
// request seems to come from the proxy itself: all shoppers then share one
// rate-limit bucket (120 requests/min for the whole site) and IP-based
// limits stop meaning anything.
//
// Read by Illuminate\Http\Middleware\TrustProxies at request time.
// TRUSTED_PROXIES: unset = none (direct exposure, e.g. the Docker image's
// own nginx); "*" = whatever proxy sits in front (only if the backend is
// unreachable except through it); or a comma-separated list of IPs/CIDRs.
return [
    'proxies' => env('TRUSTED_PROXIES'),
];
