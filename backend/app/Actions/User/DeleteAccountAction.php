<?php

declare(strict_types=1);

namespace App\Actions\User;

use App\Models\User;
use App\Services\AvatarService;
use App\Services\Sync\SyncWriteGuard;

final class DeleteAccountAction
{
    public function __construct(
        private readonly AvatarService $avatars,
    ) {}

    public function __invoke(User $user): void
    {
        $this->avatars->delete($user);

        app(SyncWriteGuard::class)->write($user->id, function () use ($user): void {
            $user->tokens()->delete();
            $user->devices()->delete();
            $user->delete();
        });
    }
}
