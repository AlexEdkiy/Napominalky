<?php

declare(strict_types=1);

namespace App\Services\Sync;

use App\Models\ShoppingList;
use App\Models\ShoppingListItem;
use App\Models\ShoppingListItemComment;
use App\Models\User;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * В sync v1 нельзя подтвердить запись без родителя или проигнорировать
 * ошибочный перенос. Отказ откатывает пакет целиком (ARCH-4 §5.3).
 */
final class SyncParentResolver
{
    /** @param  array<string, mixed>  $payload */
    public function resolveItemParent(User $user, ShoppingListItem $item, array $payload): void
    {
        if ($item->exists && ! array_key_exists('shopping_list_uuid', $payload)) {
            return;
        }

        $item->shopping_list_id = $this->parentId($user, ShoppingList::class, $payload['shopping_list_uuid'] ?? null);
    }

    /** @param  array<string, mixed>  $payload */
    public function resolveCommentParent(User $user, ShoppingListItemComment $comment, array $payload): void
    {
        if ($comment->exists && ! array_key_exists('shopping_list_item_uuid', $payload)) {
            return;
        }

        $comment->shopping_list_item_id = $this->parentId(
            $user, ShoppingListItem::class, $payload['shopping_list_item_uuid'] ?? null,
        );
    }

    /**
     * LWW допускает ссылки на мягко удалённых родителей своего аккаунта.
     * Не раскрываем, существует ли запись у другого пользователя.
     *
     * @param  class-string<ShoppingList|ShoppingListItem>  $class
     */
    private function parentId(User $user, string $class, mixed $uuid): int
    {
        if (is_string($uuid) && Str::isUuid($uuid)) {
            $id = $class::withTrashed()->where('user_id', $user->id)->where('uuid', $uuid)->value('id');
            if ($id !== null) {
                return (int) $id;
            }
        }

        throw ValidationException::withMessages(['changes' => 'Связанный список или пункт недоступен.']);
    }
}
