<?php

declare(strict_types=1);

use App\Actions\Reminder\PurgeCompletedRemindersAction;
use App\Data\SyncChangeData;
use App\Http\Middleware\GuardSyncWrites;
use App\Models\Note;
use App\Models\Reminder;
use App\Models\User;
use App\Services\Sync\SyncPullService;
use App\Services\Sync\SyncPushService;
use App\Services\Sync\SyncWriteGuard;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\Sanctum;

it('prevents a late commit from falling behind a pull cursor without blocking other owners', function (): void {
    // RefreshDatabase holds the main connection in a transaction. The second
    // session needs a committed owner, so create and remove it on that session.
    config(['database.connections.peer' => config('database.connections.pgsql')]);
    $peer = DB::connection('peer');
    $owner = DB::usingConnection('peer', fn () => User::factory()->create());
    $other = User::factory()->create();
    $pull = app(SyncPullService::class);
    $push = app(SyncPushService::class);
    $change = new SyncChangeData('note', (string) Str::uuid(), 'create', ['title' => 'B'], CarbonImmutable::now());
    $level = DB::transactionLevel();
    DB::beginTransaction();

    try {
        DB::statement("SET LOCAL lock_timeout = '100ms'");
        $expired = DB::usingConnection('peer', fn () => Reminder::factory()->for($owner)->create([
            'is_completed' => true, 'completed_at' => now()->subDays(10),
        ]));
        $peer->beginTransaction();
        $a = DB::usingConnection('peer', fn () => Note::factory()->for($owner)->create(['title' => 'A']));
        $rev = $a->server_revision;

        foreach ([
            fn () => $push->push($owner, [$change]),
            fn () => $pull->pull($owner, 0),
            fn () => app(PurgeCompletedRemindersAction::class)(),
            fn () => Note::factory()->for($owner)->create(),
        ] as $competingOperation) {
            try {
                $competingOperation();
                $this->fail('A conflicting operation passed an uncommitted revision');
            } catch (QueryException $e) {
                expect($e->getCode())->toBe('55P03');
            }
        }
        expect((int) DB::scalar('SELECT last_value FROM sync_revision_sequence'))->toBe((int) $rev);
        $independent = Note::factory()->for($other)->create();
        expect($pull->pull($other, 0)['notes'][0]['uuid'])->toBe($independent->uuid);

        $peer->commit();

        // Two readers can share an owner. A writer must wait until the
        // reader commits, even when it would modify another entity type.
        $peer->beginTransaction();
        DB::usingConnection('peer', fn () => $pull->pull($owner, 0));
        expect($pull->pull($owner, 0)['notes'][0]['title'])->toBe('A');
        expect(fn () => $push->push($owner, [$change]))->toThrow(QueryException::class, '55P03');
        $peer->commit();

        // Main still holds its shared lock. The standalone writer tries
        // three times without entering the callback or leaking a transaction.
        $peer->statement("SET lock_timeout = '75ms'");
        $attempts = 0;
        $peer->beforeExecuting(function ($sql) use (&$attempts): void {
            if (str_contains($sql, 'for update')) {
                $attempts++;
            }
        });
        expect(fn () => DB::usingConnection('peer', fn () => $push->push($owner, [$change])))
            ->toThrow(QueryException::class, '55P03');
        expect($attempts)->toBe(3)
            ->and($peer->transactionLevel())->toBe(0);
        expect($push->push($owner, [$change])->applied)->toBe([$change->uuid]);
        expect(app(PurgeCompletedRemindersAction::class)())->toBe(1);
        $first = $pull->pull($owner, (int) $expired->server_revision, 1);
        $second = $pull->pull($owner, $first['cursor'], 1);
        $third = $pull->pull($owner, $second['cursor'], 1);
        expect($first['notes'][0]['title'])->toBe('A')
            ->and($second['notes'][0]['title'])->toBe('B')
            ->and($third['reminders'][0]['uuid'])->toBe($expired->uuid)
            ->and($third['reminders'][0]['deleted_at'])->not->toBeNull()
            ->and($third['has_more'])->toBeFalse();
    } finally {
        DB::rollBack($level);
        $peer->rollBack(0);
        $peer->table('users')->where('id', $owner->id)->delete();
        DB::purge('peer');
    }
});

it('locks the owner before REST binding and holds a shared lock through the pull page', function (): void {
    $user = User::factory()->create();
    Sanctum::actingAs($user);
    $note = Note::factory()->for($user)->create();
    DB::enableQueryLog();
    $this->putJson("/api/v1/notes/{$note->uuid}", ['title' => 'Changed'])->assertOk();
    $queries = array_column(DB::getQueryLog(), 'query');
    $owner = array_keys(preg_grep('/from "users".*for update/i', $queries));
    $binding = array_keys(preg_grep('/from "notes".*"uuid"/i', $queries));
    expect($owner)->toHaveCount(1)
        ->and($binding)->not->toBeEmpty()
        ->and($owner[0])->toBeLessThan($binding[0]);

    DB::flushQueryLog();
    $page = app(SyncPullService::class)->pull($user, 0);
    $queries = array_column(DB::getQueryLog(), 'query');
    expect($queries[0])->toContain('for share')
        ->and($page['notes'][0]['title'])->toBe('Changed');
});

it('rolls back writes if the routing pipeline has rendered an error response', function (): void {
    $user = User::factory()->create();
    $request = Request::create('/api/v1/notes', 'POST');
    $request->setUserResolver(fn () => $user);
    $response = app(GuardSyncWrites::class)->handle($request, function () use ($user) {
        Note::factory()->for($user)->create();

        return response()->json(['error' => 'cancelled'], 422);
    });

    expect($response->status())->toBe(422)
        ->and(Note::where('user_id', $user->id)->count())->toBe(0);
});

it('rechecks purge eligibility under the owner lock after scanning a stale candidate', function (): void {
    $user = User::factory()->create();
    $old = Reminder::factory()->for($user)->create([
        'is_completed' => true, 'completed_at' => now()->subDays(9),
    ]);
    $reopened = false;
    DB::listen(function ($query) use ($old, &$reopened): void {
        if (! $reopened && str_contains($query->sql, 'select "id", "user_id" from "reminders"')) {
            $reopened = true;
            $old->is_completed = false;
            $old->completed_at = null;
            $old->save();
        }
    });
    expect(app(PurgeCompletedRemindersAction::class)())->toBe(0)
        ->and($reopened)->toBeTrue()
        ->and($old->fresh()->deleted_at)->toBeNull();
});

it('preserves retention for soft-deleted owners without accepting ordinary writes', function (): void {
    $user = User::factory()->create();
    $expired = Reminder::factory()->for($user)->create([
        'is_completed' => true, 'completed_at' => now()->subDays(10),
    ]);
    $user->delete();
    expect(app(PurgeCompletedRemindersAction::class)())->toBe(1)
        ->and($expired->fresh()->trashed())->toBeTrue();
    expect(fn () => app(SyncWriteGuard::class)->write($user->id, fn () => null))
        ->toThrow(ModelNotFoundException::class);
});
