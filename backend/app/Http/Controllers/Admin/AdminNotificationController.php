<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\AdminNotification;
use App\Models\DeviceToken;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The admin's notification bell (see StaffAlerts): the signed-in staff
 * member's own alerts, polled by the admin every few seconds, plus the
 * registration of their browser for desktop (push) notifications.
 */
class AdminNotificationController extends Controller
{
    private const LIMIT = 30;

    public function index(Request $request): JsonResponse
    {
        $request->validate(['after' => ['nullable', 'integer', 'min:0']]);
        $userId = $request->user()->id;

        $notifications = AdminNotification::query()
            ->where('user_id', $userId)
            ->when($request->integer('after'), fn ($q, $after) => $q->where('id', '>', $after))
            ->orderByDesc('id')
            ->limit(self::LIMIT)
            ->get(['id', 'type', 'title', 'body', 'link', 'read_at', 'created_at']);

        return response()->json([
            'data' => $notifications,
            'unread_count' => AdminNotification::where('user_id', $userId)->whereNull('read_at')->count(),
        ]);
    }

    public function markRead(Request $request, AdminNotification $adminNotification): JsonResponse
    {
        abort_unless($adminNotification->user_id === $request->user()->id, 404);

        if (! $adminNotification->read_at) {
            $adminNotification->update(['read_at' => now()]);
        }

        return response()->json(null, 204);
    }

    public function markAllRead(Request $request): JsonResponse
    {
        AdminNotification::where('user_id', $request->user()->id)
            ->whereNull('read_at')
            ->update(['read_at' => now()]);

        return response()->json(null, 204);
    }

    public function storeDeviceToken(Request $request): JsonResponse
    {
        $token = $request->validate(['token' => ['required', 'string', 'max:500']])['token'];

        DeviceToken::updateOrCreate(
            ['token' => $token],
            ['user_id' => $request->user()->id, 'platform' => 'web', 'app' => DeviceToken::APP_ADMIN]
        );

        return response()->json(null, 201);
    }

    public function destroyDeviceToken(Request $request): JsonResponse
    {
        DeviceToken::where('token', (string) $request->input('token'))
            ->where('user_id', $request->user()->id)
            ->delete();

        return response()->json(null, 204);
    }
}
