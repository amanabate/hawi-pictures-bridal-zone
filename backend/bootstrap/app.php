<?php

use App\Http\Middleware\EnsureRole;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

$apiError = fn (string $code, string $message, int $status, ?string $messageKey = null) => response()->json([
    'success' => false,
    'error' => array_filter(['code' => $code, 'messageKey' => $messageKey, 'message' => $message], fn ($v) => $v !== null),
], $status);

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->alias(['role' => EnsureRole::class]);
        // This is an API: unauthenticated requests get a JSON 401, never a redirect to a login page
        // (there is no "login" route, so building that redirect would fail with a 500).
        $middleware->redirectGuestsTo(fn (Request $request) => $request->is('api/*') ? null : '/admin');
        // Requests arrive through the Next.js proxy; trust it for client IPs (rate limiting).
        $middleware->trustProxies(at: ['127.0.0.1', '::1']);
    })
    ->withExceptions(function (Exceptions $exceptions) use ($apiError): void {
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => $request->is('api/*') || $request->expectsJson());

        $exceptions->render(fn (ValidationException $e, Request $request) => $request->is('api/*')
            ? response()->json([
                'success' => false,
                'error' => [
                    'code' => 'VALIDATION_ERROR',
                    'messageKey' => 'validation.invalid_input',
                    'message' => $e->validator->errors()->first(),
                    'fields' => $e->errors(),
                ],
            ], 400)
            : null);

        $exceptions->render(fn (AuthenticationException $e, Request $request) => $request->is('api/*')
            ? $apiError('UNAUTHENTICATED', 'Please sign in to continue.', 401, 'errors.unauthenticated')
            : null);

        $exceptions->render(fn (AuthorizationException|AccessDeniedHttpException $e, Request $request) => $request->is('api/*')
            ? $apiError('FORBIDDEN', $e->getMessage() ?: 'You do not have permission to perform this action.', 403, 'errors.forbidden')
            : null);

        $exceptions->render(fn (ThrottleRequestsException $e, Request $request) => $request->is('api/*')
            ? $apiError('RATE_LIMIT_EXCEEDED', 'Too many attempts. Please wait a moment and try again.', 429, 'errors.rate_limit')
                ->withHeaders($e->getHeaders())
            : null);

        $exceptions->render(function (NotFoundHttpException $e, Request $request) use ($apiError) {
            if (! $request->is('api/*')) {
                return null;
            }

            return $e->getPrevious() instanceof ModelNotFoundException
                ? $apiError('NOT_FOUND', 'The requested record was not found.', 404, 'errors.not_found')
                : $apiError('NOT_FOUND', 'Endpoint not found.', 404, 'errors.not_found');
        });

        $exceptions->render(function (Throwable $e, Request $request) use ($apiError) {
            if (! $request->is('api/*') || $e instanceof HttpExceptionInterface) {
                return null;
            }

            return $apiError(
                'SERVER_ERROR',
                config('app.debug') ? $e->getMessage() : 'An unexpected server error occurred.',
                500,
                'errors.server_error'
            );
        });
    })->create();
