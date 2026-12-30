<?php

declare(strict_types=1);

namespace App\Actions\User;

use App\Models\User;
use App\Services\AvatarService;
use App\Services\Sync\SyncWriteGuard;
use Illuminate\Support\Facades\DB;

final class DeleteAccountAction
{
    public function __construct(
        private readonly AvatarService $avatars,
    ) {}

    public function __invoke(User $user): void
    {
        $avatarPath = $user->avatar_path;

        app(SyncWriteGuard::class)->write($user->id, function () use ($user, $avatarPath): void {
            $user->tokens()->delete();
            $user->devices()->delete();
            $user->forceDelete();

            DB::afterCommit(function () use ($avatarPath): void {
                $this->avatars->deleteByPath($avatarPath);
            });
        });
    }
}
