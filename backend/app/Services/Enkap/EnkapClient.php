<?php

namespace App\Services\Enkap;

use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * Thin HTTP client for Maviance's Enkap payment gateway. Handles the
 * client-credentials token exchange (cached) and prefixes API calls with
 * the configured (live or sandbox) host — see the comment on
 * config('services.enkap') for why this doesn't match the WSO2 devportal's
 * own OpenAPI export.
 */
class EnkapClient
{
    private const TOKEN_CACHE_KEY = 'enkap_access_token';

    // Every resource path is served under this prefix — confirmed against
    // the real camoo/enkap-oauth SDK and live-tested. Only /token sits
    // directly on the host, with no prefix.
    private const API_PREFIX = '/purchase/v1.2';

    // Enkap calls happen inside a shopper's request (checkout, status
    // polling) and under the per-payment attempt lock: a slow Enkap must
    // never hold either for long (Laravel's default is 30s per call).
    private const CONNECT_TIMEOUT_SECONDS = 5;

    private const TIMEOUT_SECONDS = 20;

    private function baseUrl(): string
    {
        return config('services.enkap.sandbox')
            ? config('services.enkap.sandbox_url')
            : config('services.enkap.live_url');
    }

    private function tokenCacheKey(): string
    {
        return self::TOKEN_CACHE_KEY.(config('services.enkap.sandbox') ? '_sandbox' : '_live');
    }

    private function http(): PendingRequest
    {
        return Http::acceptJson()
            ->connectTimeout(self::CONNECT_TIMEOUT_SECONDS)
            ->timeout(self::TIMEOUT_SECONDS);
    }

    public function accessToken(): string
    {
        $cached = Cache::get($this->tokenCacheKey());

        if (is_string($cached) && $cached !== '') {
            return $cached;
        }

        try {
            $response = $this->http()
                ->asForm()
                ->withBasicAuth((string) config('services.enkap.consumer_key'), (string) config('services.enkap.consumer_secret'))
                ->post($this->baseUrl().'/token', [
                    'grant_type' => 'client_credentials',
                ]);
        } catch (ConnectionException $e) {
            throw new RuntimeException('Enkap is unreachable: '.$e->getMessage(), previous: $e);
        }

        $token = $response->json('access_token');

        if (! $response->successful() || ! is_string($token) || $token === '') {
            // The body (Enkap's own error) is for the logs, not for the
            // exception message, which may end up in front of a shopper.
            Log::warning('enkap_token_request_failed', [
                'status' => $response->status(),
                'body' => $response->body(),
            ]);

            throw new RuntimeException('Unable to obtain an Enkap access token (HTTP '.$response->status().').');
        }

        Cache::put($this->tokenCacheKey(), $token, now()->addMinutes(55));

        return $token;
    }

    /** Drops the cached token, so the next call really checks the credentials (admin "Tester la connexion"). */
    public function forgetAccessToken(): void
    {
        Cache::forget($this->tokenCacheKey());
    }

    public function get(string $path, array $query = []): Response
    {
        return $this->requestWithRetry(
            fn (string $token) => $this->http()->withToken($token)->get($this->baseUrl().self::API_PREFIX.$path, $query)
        );
    }

    public function post(string $path, array $body, array $headers = []): Response
    {
        return $this->requestWithRetry(
            fn (string $token) => $this->http()->withToken($token)->withHeaders($headers)
                ->post($this->baseUrl().self::API_PREFIX.$path, $body)
        );
    }

    public function delete(string $path): Response
    {
        return $this->requestWithRetry(
            fn (string $token) => $this->http()->withToken($token)->delete($this->baseUrl().self::API_PREFIX.$path)
        );
    }

    /**
     * Enkap's gateway has occasionally rejected a token as an "Invalid JWT
     * token" mere minutes after it was issued and successfully used —
     * observed live, not a caching bug on our end (a freshly re-fetched
     * token works immediately after). Rather than surface that flakiness to
     * every caller, treat any 401 as "the cached token is bad": drop it and
     * retry once with a newly-issued one before giving up.
     *
     * Network failures (timeout, DNS) surface as a RuntimeException like
     * every other Enkap error — a ConnectionException is not one, and used
     * to escape every caller's catch as an unhandled 500.
     */
    private function requestWithRetry(Closure $send): Response
    {
        try {
            $response = $send($this->accessToken());

            if ($response->status() === 401) {
                $this->forgetAccessToken();
                $response = $send($this->accessToken());
            }
        } catch (ConnectionException $e) {
            throw new RuntimeException('Enkap is unreachable: '.$e->getMessage(), previous: $e);
        }

        return $response;
    }
}
