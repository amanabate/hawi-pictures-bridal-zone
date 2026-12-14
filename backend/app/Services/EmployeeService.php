<?php

namespace App\Services;

use App\Exceptions\ApiException;
use App\Models\Employee;
use App\Models\EmployeeInvitation;
use App\Models\EmployeeSalaryMonth;
use App\Models\User;
use App\Support\ContactInput;
use App\Support\StudioClock;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Employee accounts. Receptionists get a "receptionist" login (customers, bookings, customer payments);
 * every other job gets a "staff" login (only their own assignments, notifications and salary).
 * Employees never receive owner, salary-management or business-finance access.
 */
class EmployeeService
{
    public const INVITE_DAYS_DEFAULT = 7;

    public function __construct(
        private readonly ActivityLogger $logger,
        private readonly SalaryService $salaries,
    ) {}

    /**
     * Owner creates an employee directly (login + profile + first salary).
     *
     * @param  array{fullName: string, phone: string, email?: ?string, role: string, monthlySalary: float|int|string, startDate?: ?string, password: string}  $data
     */
    public function create(array $data, User $admin): Employee
    {
        $phone = ContactInput::phone($data['phone']);
        $email = $this->cleanEmail($data['email'] ?? null);
        $this->assertContactFree($phone, $email);
        $start = $data['startDate'] ?? StudioClock::today();

        $employee = DB::transaction(function () use ($data, $phone, $email, $start, $admin) {
            $user = User::create([
                'name' => trim($data['fullName']),
                'username' => $phone,
                'email' => $email,
                'phone' => $phone,
                'role' => Employee::userRoleFor($data['role']),
                'is_active' => true,
                'password' => $data['password'], // hashed by the model cast
            ]);

            $employee = Employee::create([
                'employee_code' => $this->nextCode(),
                'user_id' => $user->id,
                'full_name' => trim($data['fullName']),
                'phone' => $phone,
                'email' => $email,
                'role' => $data['role'],
                'status' => 'active',
                'start_date' => $start,
                'created_by' => $admin->id,
            ]);
            $employee->salaryRates()->create([
                'amount' => round((float) $data['monthlySalary'], 2),
                'effective_from' => $start,
                'reason' => 'Starting salary',
                'created_by' => $admin->id,
            ]);

            return $employee;
        });

        $this->logger->log(
            'EMPLOYEE_CREATED', 'Employee Created', 'system', 'employees', (string) $employee->id,
            sprintf('%s (%s) added as %s, salary %s Birr.', $employee->full_name, $employee->employee_code, $employee->roleLabel(), number_format((float) $data['monthlySalary'])),
            null, ['role' => $employee->role, 'salary' => (float) $data['monthlySalary']]
        );

        return $employee;
    }

    /** Edits contact details, start date, role and/or status; keeps the login in step. */
    public function update(Employee $employee, array $data, User $admin): Employee
    {
        $before = $employee->only(['full_name', 'phone', 'email', 'role', 'status', 'start_date']);

        $phone = array_key_exists('phone', $data) ? ContactInput::phone($data['phone']) : $employee->phone;
        $email = array_key_exists('email', $data) ? $this->cleanEmail($data['email']) : $employee->email;
        $this->assertContactFree($phone, $email, $employee);

        if (array_key_exists('startDate', $data) && $data['startDate'] !== $employee->start_date->toDateString()) {
            $firstMonth = $employee->salaryMonths()->min('month');
            if ($firstMonth && CarbonImmutable::parse($data['startDate'])->startOfMonth()->toDateString() > $firstMonth) {
                throw new ApiException('START_DATE_LOCKED', 'The start date cannot move after a month that already has a salary record.', 409, 'errors.invalid_action');
            }
        }

        DB::transaction(function () use ($employee, $data, $phone, $email) {
            $employee->fill(array_filter([
                'full_name' => isset($data['fullName']) ? trim($data['fullName']) : null,
                'role' => $data['role'] ?? null,
                'status' => $data['status'] ?? null,
                'start_date' => $data['startDate'] ?? null,
            ], fn ($v) => $v !== null));
            $employee->phone = $phone;
            $employee->email = $email;
            $employee->save();

            if ($employee->user) {
                $employee->user->update([
                    'name' => $employee->full_name,
                    'phone' => $phone,
                    'email' => $email,
                    // the login follows the job (a receptionist gets the receptionist role)
                    'role' => Employee::userRoleFor($employee->role),
                    // inactive or suspended employees cannot sign in
                    'is_active' => $employee->status === 'active',
                ]);
                if ($employee->wasChanged('role')) {
                    $employee->user->tokens()->delete(); // sign in again with the new access
                }
                if ($employee->status !== 'active') {
                    $employee->user->tokens()->delete();
                }
            }

            // Leaving: future months opened ahead of time are dropped if nothing was paid against them.
            // The current month and all earlier months (history, money still owed) are always kept.
            if ($employee->status !== 'active') {
                $employee->salaryMonths()
                    ->where('month', '>', StudioClock::now()->startOfMonth()->toDateString())
                    ->whereDoesntHave('transactions')
                    ->delete();
            }
        });

        $after = $employee->only(array_keys($before));
        $changed = array_keys(array_filter($after, fn ($v, $k) => (string) $v !== (string) $before[$k], ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            $this->logger->log(
                'EMPLOYEE_UPDATED', 'Employee Updated', 'system', 'employees', (string) $employee->id,
                sprintf('%s (%s): changed %s.', $employee->full_name, $employee->employee_code, implode(', ', $changed)),
                array_intersect_key($before, array_flip($changed)), array_intersect_key($after, array_flip($changed))
            );
        }

        return $employee->fresh();
    }

    /**
     * New salary from a date on. Adds a rate (history is never edited). Applies from the effective
     * date's month: that month and later months already opened take the new salary; earlier months keep theirs.
     */
    public function changeSalary(Employee $employee, float $amount, string $effectiveFrom, ?string $reason, User $admin): void
    {
        $effective = CarbonImmutable::parse($effectiveFrom, config('hawi.timezone'));
        $currentMonth = StudioClock::now()->startOfMonth();
        if ($effective->startOfMonth()->lessThan($currentMonth)) {
            throw new ApiException(
                'PAST_MONTH_LOCKED',
                'A salary change cannot start in a past month; past months keep the salary that applied then.',
                409,
                'errors.invalid_action'
            );
        }
        if ($amount < 0) {
            throw new ApiException('INVALID_AMOUNT', 'Salary cannot be negative.', 400, 'validation.invalid_amount');
        }
        $before = $this->salaries->rateFor($employee, $effective->startOfMonth());

        DB::transaction(function () use ($employee, $amount, $effective, $reason, $admin) {
            $employee->salaryRates()->create([
                'amount' => round($amount, 2),
                'effective_from' => $effective->toDateString(),
                'reason' => $reason ?: null,
                'created_by' => $admin->id,
            ]);
            // Opened months from the effective month on use the salary now in effect for them.
            $employee->salaryMonths()->where('month', '>=', $effective->startOfMonth()->toDateString())->get()
                ->each(fn (EmployeeSalaryMonth $m) => $m->update(['base_salary' => $this->salaries->rateFor($employee, CarbonImmutable::parse($m->month))]));
        });

        $this->logger->log(
            'EMPLOYEE_SALARY_CHANGED', 'Employee Salary Changed', 'system', 'employees', (string) $employee->id,
            sprintf('%s (%s): salary %s → %s Birr from %s%s.', $employee->full_name, $employee->employee_code,
                $before === null ? '—' : number_format($before), number_format($amount), $effective->toDateString(), $reason ? " ({$reason})" : ''),
            ['salary' => $before], ['salary' => $amount, 'effectiveFrom' => $effective->toDateString()]
        );
    }

    // ------------------------------------------------------------------ invitations

    /** @return array{0: EmployeeInvitation, 1: string} the invitation and its raw token (for the link) */
    public function invite(array $data, User $admin): array
    {
        $phone = ! empty($data['phone']) ? ContactInput::phone($data['phone']) : null;
        $email = $this->cleanEmail($data['email'] ?? null);
        $this->assertContactFree($phone, $email);
        if ($phone && EmployeeInvitation::where('phone', $phone)->where('status', 'pending')->where('expires_at', '>', now())->exists()) {
            throw new ApiException('INVITATION_EXISTS', 'There is already a pending invitation for this phone number. Resend or revoke it instead.', 409, 'errors.invalid_action');
        }

        $token = $this->newToken();
        $invitation = EmployeeInvitation::create([
            'invitee_name' => trim($data['inviteeName']),
            'phone' => $phone,
            'email' => $email,
            'role' => $data['role'],
            'proposed_salary' => round((float) $data['proposedSalary'], 2),
            'token_hash' => EmployeeInvitation::hashToken($token),
            'token_encrypted' => $token,
            'status' => 'pending',
            'expires_at' => now()->addDays((int) ($data['expiresInDays'] ?? self::INVITE_DAYS_DEFAULT)),
            'last_sent_at' => now(),
            'created_by' => $admin->id,
        ]);

        $this->logger->log(
            'EMPLOYEE_INVITED', 'Employee Invited', 'system', 'employee_invitations', (string) $invitation->id,
            sprintf('Invited %s as %s, proposed salary %s Birr.', $invitation->invitee_name, Employee::ROLE_LABELS[$invitation->role], number_format($invitation->proposed_salary))
        );

        return [$invitation, $token];
    }

    /** New link and a fresh expiry; the previous link stops working. */
    public function resend(EmployeeInvitation $invitation, User $admin): string
    {
        if ($invitation->status !== 'pending') {
            throw new ApiException('INVITATION_CLOSED', 'Only pending or expired invitations can be resent.', 409, 'errors.invalid_action');
        }
        $token = $this->newToken();
        $invitation->update([
            'token_hash' => EmployeeInvitation::hashToken($token),
            'token_encrypted' => $token,
            'expires_at' => now()->addDays(self::INVITE_DAYS_DEFAULT),
            'send_count' => $invitation->send_count + 1,
            'last_sent_at' => now(),
        ]);
        $this->logger->log('EMPLOYEE_INVITE_RESENT', 'Invitation Resent', 'system', 'employee_invitations', (string) $invitation->id,
            "New invitation link for {$invitation->invitee_name}; the previous link no longer works.");

        return $token;
    }

    public function revoke(EmployeeInvitation $invitation): void
    {
        if ($invitation->status !== 'pending') {
            throw new ApiException('INVITATION_CLOSED', 'Only pending invitations can be revoked.', 409, 'errors.invalid_action');
        }
        $invitation->update(['status' => 'revoked', 'revoked_at' => now()]);
        $this->logger->log('EMPLOYEE_INVITE_REVOKED', 'Invitation Revoked', 'system', 'employee_invitations', (string) $invitation->id,
            "Invitation for {$invitation->invitee_name} revoked.");
    }

    /** The invitation for a link token, or a clear error when it cannot be used. */
    public function usableInvitation(string $token): EmployeeInvitation
    {
        $invitation = EmployeeInvitation::where('token_hash', EmployeeInvitation::hashToken($token))->first();
        $status = $invitation?->effectiveStatus();
        if ($status !== 'pending') {
            throw new ApiException(
                'INVITATION_INVALID',
                match ($status) {
                    'accepted' => 'This invitation has already been used.',
                    'expired' => 'This invitation has expired. Ask the studio for a new link.',
                    'revoked' => 'This invitation was cancelled by the studio.',
                    default => 'This invitation link is not valid.',
                },
                $status === null ? 404 : 410,
                'errors.invitation_invalid'
            );
        }

        return $invitation;
    }

    /** Invitee accepts: creates their login + employee profile with the invited role and salary. Single use. */
    public function accept(string $token, array $data): Employee
    {
        $phone = ContactInput::phone($data['phone']);
        $email = $this->cleanEmail($data['email'] ?? null);

        $employee = DB::transaction(function () use ($token, $data, $phone, $email) {
            $invitation = EmployeeInvitation::where('token_hash', EmployeeInvitation::hashToken($token))->lockForUpdate()->first();
            if (! $invitation || $invitation->effectiveStatus() !== 'pending') {
                $this->usableInvitation($token); // throws the right message
            }
            if ($invitation->phone && $invitation->phone !== $phone) {
                throw new ApiException('PHONE_MISMATCH', 'Use the phone number this invitation was sent to.', 400, 'validation.phone_invalid');
            }
            $this->assertContactFree($phone, $email);

            $user = User::create([
                'name' => trim($data['fullName']),
                'username' => $phone,
                'email' => $email,
                'phone' => $phone,
                'role' => Employee::userRoleFor($invitation->role),
                'is_active' => true,
                'password' => $data['password'],
            ]);
            $start = StudioClock::today();
            $employee = Employee::create([
                'employee_code' => $this->nextCode(),
                'user_id' => $user->id,
                'full_name' => trim($data['fullName']),
                'phone' => $phone,
                'email' => $email,
                'role' => $invitation->role,
                'status' => 'active',
                'start_date' => $start,
                'created_by' => $invitation->created_by,
            ]);
            $employee->salaryRates()->create([
                'amount' => $invitation->proposed_salary,
                'effective_from' => $start,
                'reason' => 'Starting salary (invitation)',
                'created_by' => $invitation->created_by,
            ]);
            $invitation->update(['status' => 'accepted', 'accepted_at' => now(), 'employee_id' => $employee->id]);

            return $employee;
        });

        $this->logger->log(
            'EMPLOYEE_INVITE_ACCEPTED', 'Invitation Accepted', 'system', 'employees', (string) $employee->id,
            sprintf('%s (%s) joined as %s.', $employee->full_name, $employee->employee_code, $employee->roleLabel()),
            null, null, $employee->full_name
        );

        return $employee;
    }

    // ------------------------------------------------------------------ helpers

    /** EMP-0001, EMP-0002… allocated under a row lock (same sequence table as booking codes). */
    private function nextCode(): string
    {
        DB::table('sequences')->insertOrIgnore(['name' => 'employee_code', 'value' => 0]);
        $value = (int) DB::table('sequences')->where('name', 'employee_code')->lockForUpdate()->value('value');
        do {
            $value++;
            $code = sprintf('EMP-%04d', $value);
        } while (Employee::where('employee_code', $code)->exists());
        DB::table('sequences')->where('name', 'employee_code')->update(['value' => $value]);

        return $code;
    }

    private function newToken(): string
    {
        return Str::random(48);
    }

    private function cleanEmail(?string $email): ?string
    {
        $email = mb_strtolower(trim((string) $email));

        return $email === '' ? null : $email;
    }

    /** One login per phone/email: refuse duplicates across employees and all accounts. */
    private function assertContactFree(?string $phone, ?string $email, ?Employee $except = null): void
    {
        if ($phone) {
            $taken = Employee::where('phone', $phone)->when($except, fn ($q) => $q->whereKeyNot($except->id))->exists()
                || User::where(fn ($q) => $q->where('phone', $phone)->orWhere('username', $phone))
                    ->when($except?->user_id, fn ($q) => $q->whereKeyNot($except->user_id))->exists();
            if ($taken) {
                throw new ApiException('PHONE_TAKEN', 'An account with this phone number already exists.', 409, 'validation.duplicate');
            }
        }
        if ($email) {
            $taken = Employee::where('email', $email)->when($except, fn ($q) => $q->whereKeyNot($except->id))->exists()
                || User::whereRaw('LOWER(email) = ?', [$email])->when($except?->user_id, fn ($q) => $q->whereKeyNot($except->user_id))->exists();
            if ($taken) {
                throw new ApiException('EMAIL_TAKEN', 'An account with this email already exists.', 409, 'validation.duplicate');
            }
        }
    }
}
