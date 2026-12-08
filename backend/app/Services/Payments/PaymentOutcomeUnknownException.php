<?php

namespace App\Services\Payments;

/**
 * The request starting a transaction was sent, but its answer never came
 * back (timeout, connection cut, aggregator 5xx): the aggregator may well
 * have created it — and pushed the prompt to the shopper's phone.
 *
 * PaymentGatewayManager records it as an UNCONFIRMED attempt under the
 * reference we sent ($merchantReference), so a callback for it can still
 * be matched (see CampayWebhookController) and no second prompt is sent
 * beside it right away.
 */
class PaymentOutcomeUnknownException extends PaymentUserException
{
    /**
     * @param  array<string, mixed>  $paymentAttributes  what to record on the payment (e.g. the number the prompt went to)
     */
    public function __construct(
        public readonly string $provider,
        public readonly string $merchantReference,
        public readonly array $paymentAttributes = [],
        ?\Throwable $previous = null,
    ) {
        parent::__construct(
            "Nous n'avons pas pu confirmer l'envoi de la demande de paiement. Si elle arrive sur votre téléphone, "
            .'vous pouvez la valider ; sinon, réessayez dans quelques minutes.',
            previous: $previous,
        );
    }
}
