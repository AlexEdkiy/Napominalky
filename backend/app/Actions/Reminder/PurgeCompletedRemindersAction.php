<?php

declare(strict_types=1);

namespace App\Actions\Reminder;

use App\Models\Reminder;
use App\Models\User;
use App\Services\Sync\SyncWriteGuard;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\ModelNotFoundException;

/**
 * Автоудаление выполненных напоминаний (DEV-25): напоминание, закрытое
 * (is_completed, completed_at) раньше чем RETENTION_DAYS дней назад,
 * мягко удаляется. Удаление — по одной модели через Eloquent, а не bulk
 * update: так срабатывает TracksSyncRevision и tombstone с новой ревизией
 * доезжает до устройств через инкрементальный pull.
 */
final class PurgeCompletedRemindersAction
{
    public const int RETENTION_DAYS = 7;

    private const int CHUNK = 200;

    /**
     * @return int количество удалённых напоминаний
     */
    public function __invoke(?CarbonInterface $now = null): int
    {
        $threshold = ($now ?? now())->copy()->subDays(self::RETENTION_DAYS);
        $purged = 0;

        $eligible = Reminder::query()
            ->completed()
            ->where('completed_at', '<', $threshold);

        // Only identify candidates outside the lock. A phone may have
        // reopened or rescheduled one since the chunk was selected.
        $candidates = (clone $eligible)->select(['id', 'user_id'])->lazyById(self::CHUNK);
        foreach ($candidates as $candidate) {
            $purged += (int) $this->purgeIfStillCompleted($eligible, $candidate);
        }

        return $purged;
    }

    /** @param  Builder<Reminder>  $eligible */
    private function purgeIfStillCompleted(Builder $eligible, Reminder $candidate): bool
    {
        try {
            return app(SyncWriteGuard::class)->write($candidate->user_id, function () use ($eligible, $candidate): bool {
                $current = (clone $eligible)->where('user_id', $candidate->user_id)->find($candidate->id);

                return $current?->delete() === true;
            }, includeDeletedOwner: true);
        } catch (ModelNotFoundException $e) {
            // Account deletion can win the race between the scan and the lock.
            if ($e->getModel() !== User::class) {
                throw $e;
            }

            return false;
        }
    }
}
