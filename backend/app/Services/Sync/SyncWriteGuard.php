<?php

declare(strict_types=1);

namespace App\Services\Sync;

use App\Models\User;
use Closure;
use Illuminate\Database\Connection;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/**
 * ARCH-4 §5.2. Lock the owner before binding domain models or allocating
 * revisions. The lock lasts through commit, including derived writes.
 */
final class SyncWriteGuard
{
    private ?Connection $writer = null;

    private ?int $owner = null;

    /**
     * @template T
     *
     * @param  Closure(): T  $work
     * @return T
     */
    public function write(
        int $userId,
        Closure $work,
        ?Connection $connection = null,
        bool $includeDeletedOwner = false,
    ): mixed {
        $db = $connection ?? DB::connection();
        if ($this->writer === $db && $this->owner === $userId) {
            return $work();
        }

        return $this->locked($db, $userId, true, function () use ($db, $userId, $work) {
            $previous = [$this->writer, $this->owner];
            [$this->writer, $this->owner] = [$db, $userId];
            try {
                return $work();
            } finally {
                [$this->writer, $this->owner] = $previous;
            }
        }, $includeDeletedOwner);
    }

    /**
     * @template T
     *
     * @param  Closure(): T  $page
     * @return T
     */
    public function read(int $userId, Closure $page): mixed
    {
        return $this->locked(DB::connection(), $userId, false, $page);
    }

    /** Only for push/pull inside the owner lock. REST writes remain available. */
    public function requireSyncEnabled(int $userId): void
    {
        if (! User::query()->whereKey($userId)->value('sync_enabled')) {
            abort(response()->json([
                'code' => 'sync_disabled',
                'message' => 'Синхронизация отключена для аккаунта.',
            ], 403));
        }
    }

    private function locked(
        Connection $db,
        int $userId,
        bool $exclusive,
        Closure $work,
        bool $includeDeletedOwner = false,
    ): mixed {
        // Never replay request handlers or mutated Eloquent objects. Only
        // retry acquiring the first lock, and only in our own transaction.
        $attempts = $db->transactionLevel() === 0 ? 3 : 1;
        $started = false;
        for ($attempt = 1; ; $attempt++) {
            try {
                return $db->transaction(function () use ($db, $userId, $exclusive, $work, $includeDeletedOwner, &$started) {
                    if ($db->transactionLevel() === 1) {
                        // Keep an existing operator-supplied timeout.
                        $db->selectOne(<<<'SQL'
                            SELECT set_config('lock_timeout', '3s', true)
                            WHERE current_setting('lock_timeout') = '0'
                            SQL);
                    }

                    $owner = $db->table('users')->where('id', $userId);
                    if (! $includeDeletedOwner) {
                        $owner->whereNull('deleted_at');
                    }
                    $exclusive ? $owner->lockForUpdate() : $owner->sharedLock();
                    if ($owner->first(['id']) === null) {
                        throw (new ModelNotFoundException)->setModel(User::class, [$userId]);
                    }

                    $started = true;

                    return $work();
                });
            } catch (QueryException $e) {
                if ($started || $attempt >= $attempts || ! in_array($e->getCode(), ['55P03', '40P01'], true)) {
                    throw $e;
                }
            }
        }
    }
}
