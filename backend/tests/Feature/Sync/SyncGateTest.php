<?php

declare(strict_types=1);

use App\Models\Device;
use App\Models\Note;
use App\Models\User;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

it('stops stale clients across sessions without blocking REST and resumes from the saved cursor', function (): void {
    $owner = User::factory()->syncEnabled()->create();
    $stale = $owner->fresh();
    Sanctum::actingAs($owner);
    $this->patchJson('/api/v1/settings/sync', ['sync_enabled' => false])->assertOk();
    Sanctum::actingAs($stale);
    $uuid = (string) Str::uuid();
    $body = [
        'device_uuid' => (string) Str::uuid(),
        'changes' => [[
            'entity_type' => 'note', 'uuid' => $uuid, 'operation' => 'create',
            'updated_at' => '2026-10-10T12:00:00Z', 'payload' => ['title' => 'Offline draft'],
        ]],
    ];
    $this->postJson('/api/v1/sync/push', $body)->assertForbidden()
        ->assertJsonPath('code', 'sync_disabled')->assertJsonMissingPath('data.applied');
    expect(Note::withTrashed()->where('uuid', $uuid)->exists())->toBeFalse()
        ->and(Device::count())->toBe(0);
    $this->postJson('/api/v1/notes', ['title' => 'Web'])->assertCreated();
    $this->getJson('/api/v1/notes')->assertOk()->assertJsonCount(1, 'data');
    $this->getJson('/api/v1/sync/changes?since=0')->assertForbidden()
        ->assertJsonPath('code', 'sync_disabled')->assertJsonMissingPath('data')->assertJsonMissingPath('meta');
    $this->getJson('/api/v1/sync/status')->assertOk()->assertExactJson([
        'data' => ['sync_enabled' => false, 'task_statuses_enabled' => true, 'cursor' => null],
    ]);
    $this->patchJson('/api/v1/settings/sync', ['sync_enabled' => true])->assertOk()->assertJsonPath('data.sync_enabled', true);
    $this->postJson('/api/v1/sync/push', $body)->assertOk()->assertJsonPath('data.applied', [$uuid]);
    $this->getJson('/api/v1/sync/changes?since=0')->assertOk()->assertJsonCount(2, 'data.notes');
});

it('does not expose payloads or another account revision to the web meter', function (): void {
    $this->getJson('/api/v1/sync/status')->assertUnauthorized();
    $owner = User::factory()->syncEnabled()->create();
    Sanctum::actingAs($owner);
    $note = Note::factory()->for($owner)->create();
    Note::factory()->create();
    $this->getJson('/api/v1/sync/status')->assertOk()->assertExactJson([
        'data' => ['sync_enabled' => true, 'task_statuses_enabled' => true, 'cursor' => $note->server_revision],
    ]);
});
