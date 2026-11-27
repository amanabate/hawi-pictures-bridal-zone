<?php

namespace App\Exceptions;

use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A business-rule failure reported to the client as
 * {success: false, error: {code, messageKey, message}}.
 */
class ApiException extends RuntimeException
{
    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $status = 400,
        public readonly ?string $messageKey = null,
    ) {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'success' => false,
            'error' => array_filter([
                'code' => $this->errorCode,
                'messageKey' => $this->messageKey,
                'message' => $this->getMessage(),
            ], fn ($v) => $v !== null),
        ], $this->status);
    }
}
