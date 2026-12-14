<?php

declare(strict_types=1);

namespace App\Actions\User;

use App\Models\User;
use App\Services\Sync\SyncWriteGuard;

final class ToggleSyncAction
{
    public function __construct(private readonly SyncWriteGuard $guard) {}

    public function __invoke(User $user, bool $enabled): User
    {
        return $this->guard->write($user->id, function () use ($user, $enabled): User {
            // Auth may have read the previous flag before another session toggled it.
            $current = User::query()->findOrFail($user->id);
            $current->sync_enabled = $enabled;
            $current->saveOrFail();

            return $current;
        });
    }
}
