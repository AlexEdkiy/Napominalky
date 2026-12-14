<?php

declare(strict_types=1);

namespace App\Http\Resources;

use App\Models\User;
use App\Services\AvatarService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * @mixin User
 */
final class UserResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'uuid' => $this->uuid,
            'name' => $this->name,
            'email' => $this->email,
            // data:image/<mime>;base64,<...> либо null; сырой avatar_path не отдаётся
            'avatar' => app(AvatarService::class)->toDataUri($this->avatar_path),
            'is_admin' => $this->is_admin,
            'is_super_admin' => $this->is_super_admin,
            'is_active' => $this->is_active,
            'sync_enabled' => $this->sync_enabled,
            'task_statuses_enabled' => $this->task_statuses_enabled ?? true,
            'created_at' => $this->created_at?->toISOString(),
        ];
    }
}
