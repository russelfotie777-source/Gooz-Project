<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\NewsletterSubscriberResource;
use App\Models\NewsletterSubscriber;
use Carbon\CarbonInterface;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Newsletter sign-ups collected by the storefront footer form
 * (NewsletterController::subscribe). Nothing sends the newsletter itself:
 * this lists the addresses and exports them for whatever mailing tool is
 * used.
 */
class NewsletterSubscriberController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $subscribers = $this->filtered($request)->latest()->latest('id')->paginate(20);

        return NewsletterSubscriberResource::collection($subscribers)->additional([
            'counts' => [
                'active' => NewsletterSubscriber::whereNull('unsubscribed_at')->count(),
                'unsubscribed' => NewsletterSubscriber::whereNotNull('unsubscribed_at')->count(),
            ],
        ]);
    }

    /**
     * CSV of the subscribers matching the same filters as index(). Starts
     * with a UTF-8 BOM and uses ";" so Excel (French locale) opens it in
     * columns without an import wizard.
     */
    public function export(Request $request): StreamedResponse
    {
        // chunkById() walks the rows in id order (= sign-up order) itself.
        $query = $this->filtered($request);
        $filename = 'newsletter-abonnes-'.now()->format('Y-m-d').'.csv';

        return response()->streamDownload(function () use ($query) {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF");
            fputcsv($out, ['Email', 'Statut', "Date d'inscription", 'Date de désinscription'], ';');

            $query->chunkById(500, function ($subscribers) use ($out) {
                foreach ($subscribers as $subscriber) {
                    fputcsv($out, [
                        $this->csvSafe($subscriber->email),
                        $subscriber->unsubscribed_at ? 'Désinscrit' : 'Actif',
                        $this->localTime($subscriber->created_at),
                        $this->localTime($subscriber->unsubscribed_at),
                    ], ';');
                }
            });

            fclose($out);
        }, $filename, ['Content-Type' => 'text/csv; charset=UTF-8']);
    }

    /** Removes an address entirely, e.g. when someone asks to be forgotten. */
    public function destroy(NewsletterSubscriber $newsletterSubscriber)
    {
        $newsletterSubscriber->delete();

        return response()->json(null, 204);
    }

    /**
     * Dates are stored in UTC; the file is read in Cameroon, where the admin
     * page already shows local time.
     */
    private function localTime(?CarbonInterface $date): string
    {
        return $date ? $date->copy()->timezone('Africa/Douala')->format('Y-m-d H:i') : '';
    }

    /**
     * An address like "=1+1@x.com" passes email validation but Excel would
     * run it as a formula: a leading apostrophe makes it plain text.
     */
    private function csvSafe(string $value): string
    {
        return preg_match('/^[=+\-@\t\r]/', $value) ? "'".$value : $value;
    }

    private function filtered(Request $request): Builder
    {
        $request->validate([
            'status' => ['nullable', 'in:active,unsubscribed'],
            'q' => ['nullable', 'string', 'max:255'],
        ]);

        return NewsletterSubscriber::query()
            ->when($request->query('status') === 'active', fn ($q) => $q->whereNull('unsubscribed_at'))
            ->when($request->query('status') === 'unsubscribed', fn ($q) => $q->whereNotNull('unsubscribed_at'))
            ->when($request->query('q'), fn ($q, $search) => $q->where('email', 'like', '%'.$search.'%'));
    }
}
