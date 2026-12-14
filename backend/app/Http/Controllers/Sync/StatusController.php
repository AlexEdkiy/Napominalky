<?php

declare(strict_types=1);

namespace App\Http\Controllers\Sync;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\Sync\SyncEntities;
use App\Services\Sync\SyncWriteGuard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

final class StatusController extends Controller
{
    /** Account metadata only. The web meter must never download a page of records. */
    public function __invoke(Request $request, SyncWriteGuard $guard): JsonResponse
    {
        $id = $request->user()->id;

        return $guard->read($id, function () use ($id): JsonResponse {
            $owner = User::query()->findOrFail($id, ['sync_enabled', 'task_statuses_enabled']);
            $enabled = $owner->sync_enabled;
            $cursor = null;
            if ($enabled) {
                $cursor = 0;
                foreach (SyncEntities::all() as $type) {
                    $class = SyncEntities::modelFor($type);
                    $revision = $class::withTrashed()->where('user_id', $id)->max('server_revision');
                    $cursor = max($cursor, (int) $revision);
                }
            }

            return response()->json(['data' => [
                'sync_enabled' => $enabled,
                'task_statuses_enabled' => $owner->task_statuses_enabled,
                'cursor' => $cursor,
            ]])
                ->header('Cache-Control', 'private, no-store');
        });
    }
}
