<?php

namespace App\Http\Controllers\Api\PublicApi;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Services\EmployeeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The invitee's side of an invitation link: see it, then accept it once. */
class InvitationController extends Controller
{
    public function __construct(private readonly EmployeeService $employees) {}

    public function show(string $token): JsonResponse
    {
        $i = $this->employees->usableInvitation($token);

        return response()->json(['success' => true, 'data' => [
            'inviteeName' => $i->invitee_name,
            'phone' => $i->phone,
            'email' => $i->email,
            'roleLabel' => Employee::ROLE_LABELS[$i->role] ?? $i->role,
            'expiresAt' => $i->expires_at->setTimezone(config('hawi.timezone'))->toIso8601String(),
        ]]);
    }

    public function accept(Request $request, string $token): JsonResponse
    {
        $data = $request->validate([
            'fullName' => ['required', 'string', 'max:255'],
            'phone' => ['required', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'password' => ['required', 'string', 'min:8', 'max:255', 'confirmed'],
        ]);
        $employee = $this->employees->accept($token, $data);

        return response()->json(['success' => true, 'data' => [
            'employeeCode' => $employee->employee_code,
            'fullName' => $employee->full_name,
            'roleLabel' => $employee->roleLabel(),
            'username' => $employee->phone,
        ]], 201);
    }
}
