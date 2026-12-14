<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Services\Sync\SyncWriteGuard;
use Closure;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

final class GuardSyncWrites
{
    public function __construct(private readonly SyncWriteGuard $guard) {}

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->isMethodSafe()) {
            return $next($request);
        }

        try {
            return $this->guard->write($request->user()->id, function () use ($request, $next): Response {
                $response = $next($request);
                // Laravel's routing pipeline may have rendered an exception
                // already. Roll back before returning the original response.
                if (! $response->isSuccessful()) {
                    throw new HttpResponseException($response);
                }

                return $response;
            });
        } catch (HttpResponseException $e) {
            return $e->getResponse();
        }
    }
}
