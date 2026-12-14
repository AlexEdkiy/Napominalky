<?php

declare(strict_types=1);

namespace App\Actions\User;

use App\Models\User;
use App\Services\Sync\SyncWriteGuard;

final class ToggleTaskStatusesAction
{
    public function __construct(private readonly SyncWriteGuard $guard) {}

    public function __invoke(User $user, bool $enabled): User
    {
        return $this->guard->write($user->id, function () use ($user, $enabled): User {
            $current = User::query()->findOrFail($user->id);
            $current->task_statuses_enabled = $enabled;
            $current->saveOrFail();

            return $current;
        });
    }
}
