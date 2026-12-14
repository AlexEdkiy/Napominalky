<?php

declare(strict_types=1);

namespace App\Actions\User;

use App\Models\User;
use App\Services\Sync\SyncWriteGuard;

final class DeleteUserAction
{
    public function __invoke(User $user): void
    {
        app(SyncWriteGuard::class)->write($user->id, function () use ($user): void {
            $user->revokeTokens();
            $user->delete();
        });
    }
}
