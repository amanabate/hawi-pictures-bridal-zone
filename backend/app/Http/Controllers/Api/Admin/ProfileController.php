<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Services\ActivityLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;

class ProfileController extends Controller
{
    public function __construct(private readonly ActivityLogger $logger) {}

    /**
     * Change the authenticated user's password.
     * Any authenticated user (owner, receptionist, or staff) can change their own password.
     */
    public function changePassword(Request $request): JsonResponse
    {
        $request->validate([
            'current_password' => ['required', 'string'],
            'new_password' => ['required', 'string', 'confirmed', Password::min(6)],
        ]);

        $user = $request->user();

        // Verify the current password
        if (! Hash::check($request->input('current_password'), $user->password)) {
            throw new ApiException(
                'INVALID_PASSWORD',
                'The current password is incorrect.',
                400,
                'errors.invalid_password'
            );
        }

        // Update the password
        $user->password = Hash::make($request->input('new_password'));
        $user->save();

        // Log the activity
        $this->logger->log(
            'PASSWORD_CHANGED',
            'Password Changed',
            'system',
            'users',
            (string) $user->id,
            "{$user->roleLabel()} ({$user->username}) changed their password.",
            actorName: $user->roleLabel()
        );

        return response()->json([
            'success' => true,
            'data' => ['message' => 'Password changed successfully.'],
        ]);
    }
}
