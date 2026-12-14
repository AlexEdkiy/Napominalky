<?php

declare(strict_types=1);

namespace App\Http\Controllers\Settings;

use App\Actions\User\ToggleTaskStatusesAction;
use App\Http\Controllers\Controller;
use App\Http\Requests\Settings\ToggleTaskStatusesRequest;
use App\Http\Resources\UserResource;

final class ToggleTaskStatusesController extends Controller
{
    public function __invoke(ToggleTaskStatusesRequest $request, ToggleTaskStatusesAction $toggle): UserResource
    {
        return UserResource::make($toggle($request->user(), $request->boolean('task_statuses_enabled')));
    }
}
