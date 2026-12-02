<?php

namespace App\Services\Campay;

use Closure;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Thin HTTP client for Campay's API. Authenticates with either the
 * application's permanent token, or its API username/password exchanged
 * for a temporary token (POST /token/, cached until shortly before it
 * expires). Every call carries "Authorization: Token <token>".
 */
class CampayClient
{
    private const TOKEN_CACHE_KEY = 'campay_access_token';

    // Campay calls happen inside a shopper's request (checkout, status
    // polling): never let a slow Campay hold that request for long.
    private const CONNECT_TIMEOUT_SECONDS = 5;

    private const TIMEOUT_SECONDS = 20;

    public function baseUrl(): string
    {
        return rtrim(config('services.campay.sandbox')
            ? config('services.campay.sandbox_url')
            : config('services.campay.live_url'), '/');
    }

    private function tokenCacheKey(): string
    {
        return self::TOKEN_CACHE_KEY.(config('services.campay.sandbox') ? '_sandbox' : '_live');
    }

    private function usesPermanentToken(): bool
    {
        return filled(config('services.campay.permanent_token'));
    }

    public function accessToken(): string
    {
        if ($this->usesPermanentToken()) {
            return config('services.campay.permanent_token');
        }

        if ($cached = Cache::get($this->tokenCacheKey())) {
            return $cached;
        }

        $response = $this->http()->post($this->baseUrl().'/token/', [
            'username' => config('services.campay.username'),
            'password' => config('services.campay.password'),
        ]);

        $token = $response->json('token');

        if (! $response->successful() || ! is_string($token) || $token === '') {
            throw new RuntimeException('Unable to obtain a Campay access token (HTTP '.$response->status().').');
        }

        // Renewed two minutes early so a token never expires mid-request.
        $ttl = max(60, (int) $response->json('expires_in', 3600) - 120);
        Cache::put($this->tokenCacheKey(), $token, $ttl);

        return $token;
    }

    public function forgetAccessToken(): void
    {
        Cache::forget($this->tokenCacheKey());
    }

    public function get(string $path, array $query = []): Response
    {
        return $this->requestWithRetry(
            fn (string $token) => $this->http($token)->get($this->baseUrl().$path, $query)
        );
    }

    public function post(string $path, array $body): Response
    {
        return $this->requestWithRetry(
            fn (string $token) => $this->http($token)->post($this->baseUrl().$path, $body)
        );
    }

    private function http(?string $token = null): PendingRequest
    {
        $request = Http::acceptJson()
            ->asJson()
            ->connectTimeout(self::CONNECT_TIMEOUT_SECONDS)
            ->timeout(self::TIMEOUT_SECONDS);

        return $token ? $request->withHeaders(['Authorization' => 'Token '.$token]) : $request;
    }

    /**
     * A cached temporary token can be revoked/expired on Campay's side
     * before our own TTL runs out: on a 401, drop it and retry once with a
     * fresh one. Network failures (timeout, DNS) surface as a
     * RuntimeException like every other Campay error, so callers only ever
     * have one exception type to handle.
     */
    private function requestWithRetry(Closure $send): Response
    {
        try {
            $response = $send($this->accessToken());

            if ($response->status() === 401 && ! $this->usesPermanentToken()) {
                $this->forgetAccessToken();
                $response = $send($this->accessToken());
            }
        } catch (ConnectionException $e) {
            throw new RuntimeException('Campay is unreachable: '.$e->getMessage(), previous: $e);
        }

        return $response;
    }
}
