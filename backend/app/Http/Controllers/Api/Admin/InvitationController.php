<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\EmployeeInvitation;
use App\Services\EmployeeService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** My Employees → Invitations (owner only). The link is {site}/join/{token}. */
class InvitationController extends Controller
{
    public function __construct(private readonly EmployeeService $employees) {}

    public function index(Request $request): JsonResponse
    {
        $status = $request->query('status');
        $rows = EmployeeInvitation::with('employee')->latest()->get()
            ->map(fn ($i) => $this->present($i))
            ->when(in_array($status, ['pending', 'accepted', 'expired', 'revoked'], true), fn ($c) => $c->where('status', $status))
            ->values();
        $all = EmployeeInvitation::all()->countBy(fn ($i) => $i->effectiveStatus());

        return response()->json(['success' => true, 'data' => $rows, 'counts' => [
            'pending' => (int) ($all['pending'] ?? 0),
            'accepted' => (int) ($all['accepted'] ?? 0),
            'expired' => (int) ($all['expired'] ?? 0),
            'revoked' => (int) ($all['revoked'] ?? 0),
        ]]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'inviteeName' => ['required', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:20'],
            'email' => ['nullable', 'email', 'max:255'],
            'role' => ['required', Rule::in(Employee::ROLES)],
            'proposedSalary' => ['required', 'numeric', 'min:0', 'max:10000000'],
            'expiresInDays' => ['nullable', 'integer', 'min:1', 'max:30'],
        ]);
        [$invitation] = $this->employees->invite($data, $request->user());

        return response()->json(['success' => true, 'data' => $this->present($invitation)], 201);
    }

    public function resend(EmployeeInvitation $invitation, Request $request): JsonResponse
    {
        $this->employees->resend($invitation, $request->user());

        return response()->json(['success' => true, 'data' => $this->present($invitation->fresh())]);
    }

    public function revoke(EmployeeInvitation $invitation): JsonResponse
    {
        $this->employees->revoke($invitation);

        return response()->json(['success' => true, 'data' => $this->present($invitation->fresh())]);
    }

    private function present(EmployeeInvitation $i): array
    {
        $status = $i->effectiveStatus();
        $tz = config('hawi.timezone');

        return [
            'id' => $i->id,
            'inviteeName' => $i->invitee_name,
            'phone' => $i->phone,
            'email' => $i->email,
            'role' => $i->role,
            'roleLabel' => Employee::ROLE_LABELS[$i->role] ?? $i->role,
            'proposedSalary' => (float) $i->proposed_salary,
            'status' => $status,
            // only a usable link is ever handed out
            'token' => $status === 'pending' ? $i->token_encrypted : null,
            'createdAt' => $i->created_at?->setTimezone($tz)->toIso8601String(),
            'expiresAt' => $i->expires_at->setTimezone($tz)->toIso8601String(),
            'acceptedAt' => $i->accepted_at?->setTimezone($tz)->toIso8601String(),
            'revokedAt' => $i->revoked_at?->setTimezone($tz)->toIso8601String(),
            'sendCount' => $i->send_count,
            'employee' => $i->employee ? ['id' => $i->employee->id, 'employeeCode' => $i->employee->employee_code, 'fullName' => $i->employee->full_name] : null,
        ];
    }
}
