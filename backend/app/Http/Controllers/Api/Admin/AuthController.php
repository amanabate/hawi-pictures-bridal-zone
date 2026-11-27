<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\ActivityLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;

class AuthController extends Controller
{
    public function __construct(private readonly ActivityLogger $logger) {}

    /** Sign in with username, email or phone plus password; returns a Sanctum bearer token. */
    public function login(Request $request): JsonResponse
    {
        $request->validate([
            'identifier' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string', 'max:255'],
        ]);

        $identifier = trim($request->input('identifier'));
        $user = User::query()
            ->whereRaw('LOWER(username) = ?', [mb_strtolower($identifier)])
            ->orWhereRaw('LOWER(email) = ?', [mb_strtolower($identifier)])
            ->orWhere('phone', $identifier)
            ->first();

        // Always run a hash check so response time does not reveal whether the account exists.
        $valid = Hash::check($request->input('password'), $user?->password ?? '$2y$12$'.str_repeat('a', 53));
        if (! $user || ! $valid || ! $user->is_active) {
            throw new ApiException('INVALID_CREDENTIALS', 'Invalid username or password.', 401, 'errors.invalid_credentials');
        }

        return $this->issueToken($user);
    }

    /** Legacy PIN sign-in: {role?, passcode}. Each role's PIN comes from the environment. */
    public function pin(Request $request): JsonResponse
    {
        $request->validate([
            'role' => ['nullable', 'in:owner,receptionist,staff'],
            'passcode' => ['required', 'string', 'max:255'],
        ]);

        $roles = $request->filled('role') ? [$request->input('role')] : array_keys(config('hawi.admin_pins'));
        $matched = null;
        foreach ($roles as $role) {
            $pin = config("hawi.admin_pins.$role");
            if (is_string($pin) && $pin !== '' && hash_equals($pin, (string) $request->input('passcode'))) {
                $matched = $role;
                break;
            }
        }

        $user = $matched ? User::where('role', $matched)->where('is_active', true)->orderBy('id')->first() : null;
        if (! $user) {
            throw new ApiException(
                'INVALID_CREDENTIALS',
                'Invalid administrative PIN or unauthorized role.',
                401,
                'errors.invalid_credentials'
            );
        }

        $response = $this->issueToken($user)->getData(true);
        // Keep the original response fields alongside the new user/token payload.
        $response['data'] += ['role' => $user->role, 'fullName' => $user->name];

        return response()->json($response);
    }

    public function logout(Request $request): JsonResponse
    {
        $request->user()->currentAccessToken()->delete();

        return response()->json(['success' => true, 'data' => ['message' => 'Signed out.']]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => ['user' => $request->user()->toAdminArray()]]);
    }

    private function issueToken(User $user): JsonResponse
    {
        $token = $user->createToken('admin-dashboard', [$user->role])->plainTextToken;

        $this->logger->log(
            'ADMIN_SIGNED_IN', 'Admin Signed In', 'system', 'users', (string) $user->id,
            "{$user->roleLabel()} ({$user->username}) signed in.",
            actorName: $user->roleLabel()
        );

        return response()->json([
            'success' => true,
            'data' => ['token' => $token, 'user' => $user->toAdminArray()],
        ]);
    }
}
