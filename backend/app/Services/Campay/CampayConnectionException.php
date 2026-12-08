<?php

namespace App\Services\Campay;

use RuntimeException;

/**
 * A request was sent to Campay but no answer came back (timeout,
 * connection cut). Unlike every other failure, Campay may have acted on it
 * — for a collect, the prompt may be on the shopper's phone.
 */
class CampayConnectionException extends RuntimeException {}
