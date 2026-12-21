<?php

namespace App\Jobs;

use App\Models\DeviceToken;
use App\Services\FirebaseMessaging;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Pushes a staff alert (see StaffAlerts) to every admin browser of the
 * given staff members. Data-only message: the admin's service worker
 * (admin/public/firebase-messaging-sw.js) builds the OS notification
 * itself, so a click opens the right admin page.
 */
class SendStaffPushJob implements ShouldQueue
{
    use Queueable;

    /**
     * @param  list<int>  $userIds
     */
    public function __construct(
        private readonly array $userIds,
        private readonly string $type,
        private readonly string $title,
        private readonly string $body,
        private readonly ?string $link,
    ) {}

    public function handle(FirebaseMessaging $messaging): void
    {
        $tokens = DeviceToken::query()
            ->whereIn('user_id', $this->userIds)
            ->where('app', DeviceToken::APP_ADMIN)
            ->get();

        foreach ($tokens as $deviceToken) {
            try {
                $result = $messaging->send($deviceToken->token, $this->title, $this->body, [
                    'type' => $this->type,
                    'link' => $this->link ?? '/dashboard',
                ], displayNotification: false);
            } catch (Throwable $e) {
                Log::error('staff_push_failed', [
                    'device_token_id' => $deviceToken->id,
                    'error' => $e->getMessage(),
                ]);

                continue;
            }

            if ($result['invalidToken']) {
                $deviceToken->delete();
            }
        }
    }
}
