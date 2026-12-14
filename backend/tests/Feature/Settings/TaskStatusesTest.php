<?php

declare(strict_types=1);

use App\Enums\TaskStatus;
use App\Models\ShoppingList;
use App\Models\ShoppingListItem;
use App\Models\User;
use Laravel\Sanctum\Sanctum;

it('requires authentication and a valid preference', function (): void {
    $url = '/api/v1/settings/task-statuses';
    $this->patchJson($url, ['task_statuses_enabled' => false])->assertUnauthorized();
    $user = User::factory()->create();
    Sanctum::actingAs($user);
    foreach ([[], ['task_statuses_enabled' => null], ['task_statuses_enabled' => 'yes']] as $invalid) {
        $this->patchJson($url, $invalid)->assertUnprocessable()->assertJsonValidationErrors('task_statuses_enabled');
    }
    $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.task_statuses_enabled', true);
});

it('shares visibility between sessions even with sync off and preserves task and item state', function (): void {
    $user = User::factory()->create(['sync_enabled' => false]);
    $other = User::factory()->create();
    $task = ShoppingList::factory()->create([
        'user_id' => $user->id, 'type' => 'tasks',
        'status_is_manual' => true, 'status' => TaskStatus::Postponed,
    ]);
    $item = ShoppingListItem::factory()->create([
        'shopping_list_id' => $task->id, 'status' => TaskStatus::InProgress,
    ]);
    $checked = ShoppingListItem::factory()->create([
        'shopping_list_id' => $task->id, 'status' => TaskStatus::Done, 'is_checked' => true,
    ]);
    $snapshot = fn () => [$task->fresh()->getRawOriginal(), $item->fresh()->getRawOriginal(), $checked->fresh()->getRawOriginal()];
    $before = $snapshot();
    foreach ([false, true] as $enabled) {
        Sanctum::actingAs($user);
        $this->patchJson('/api/v1/settings/task-statuses', [
            'task_statuses_enabled' => $enabled, 'sync_enabled' => true, 'user_id' => $other->id,
        ])->assertOk()->assertJsonPath('data.task_statuses_enabled', $enabled)->assertJsonPath('data.sync_enabled', false);
        Sanctum::actingAs($user->fresh());
        $this->getJson('/api/v1/auth/me')->assertOk()->assertJsonPath('data.task_statuses_enabled', $enabled);
        $this->getJson('/api/v1/sync/status')->assertOk()->assertJsonPath('data.task_statuses_enabled', $enabled);
        expect($other->fresh()->task_statuses_enabled)->toBeTrue()
            ->and($snapshot())->toBe($before);
    }
});
