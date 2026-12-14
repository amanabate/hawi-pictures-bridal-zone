<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Employee;
use App\Models\EmployeeInvitation;
use App\Models\User;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/** My Employees: manual creation, invitations, roles, status, access control. */
class EmployeeTest extends TestCase
{
    private function createEmployee(array $overrides = [])
    {
        $this->actAsOwner();

        return $this->postJson('/api/admin/employees', array_merge([
            'fullName' => 'John Bekele', 'phone' => '0911555001', 'email' => 'john@example.com', 'role' => 'camera_man',
            'monthlySalary' => 8000, 'startDate' => '2026-11-01', 'password' => 'secret-123', 'password_confirmation' => 'secret-123',
        ], $overrides));
    }

    public function test_owner_creates_an_employee_with_a_staff_login(): void
    {
        $res = $this->createEmployee()->assertCreated()
            ->assertJsonPath('data.employeeCode', 'EMP-0001')
            ->assertJsonPath('data.roleLabel', 'Camera Man')
            ->assertJsonPath('data.status', 'active')
            ->assertJsonPath('data.monthlySalary', 8000)
            ->assertJsonPath('data.account.username', '0911555001')
            ->assertJsonCount(1, 'data.salaryHistory');

        $user = User::where('phone', '0911555001')->firstOrFail();
        $this->assertSame(User::ROLE_STAFF, $user->role, 'employees never get owner/finance access automatically');
        $this->assertNotSame('secret-123', $user->password);
        $this->assertTrue(ActivityLog::where('title', 'Employee Created')->exists());

        // the employee can sign in with their phone
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/admin/login', ['identifier' => '0911555001', 'password' => 'secret-123'])->assertOk();

        // and shows up in All Employees immediately
        $this->actAsOwner();
        $this->getJson('/api/admin/employees?search=John')->assertOk()
            ->assertJsonPath('data.0.id', $res->json('data.id'))
            ->assertJsonPath('counts.active', 1);
    }

    public function test_employee_without_email_and_duplicate_accounts_are_refused(): void
    {
        $this->createEmployee(['email' => null])->assertCreated()->assertJsonPath('data.email', null);
        $this->assertApiError($this->createEmployee(['email' => 'other@example.com']), 409, 'PHONE_TAKEN');
        $this->assertApiError($this->createEmployee(['phone' => '0911555002', 'email' => 'admin@hawipictures.com']), 409, 'EMAIL_TAKEN');
        $this->createEmployee(['phone' => '0911555003', 'email' => null, 'password_confirmation' => 'different'])->assertStatus(400);
        $this->createEmployee(['phone' => '0911555003', 'email' => null, 'password' => 'short', 'password_confirmation' => 'short'])->assertStatus(400);
        $this->createEmployee(['phone' => '0911555003', 'email' => null, 'monthlySalary' => -1])->assertStatus(400);
        $this->createEmployee(['phone' => '0911555003', 'email' => null, 'role' => 'admin'])->assertStatus(400);
    }

    public function test_change_role_status_and_details(): void
    {
        $id = $this->createEmployee()->json('data.id');

        $this->patchJson("/api/admin/employees/$id", ['role' => 'makeup_artist'])->assertOk()->assertJsonPath('data.roleLabel', 'Makeup Artist');
        $this->assertTrue(ActivityLog::where('title', 'Employee Updated')->exists());

        // inactive / suspended employees cannot sign in
        $this->patchJson("/api/admin/employees/$id", ['status' => 'suspended'])->assertOk()->assertJsonPath('data.account.canSignIn', false);
        $this->app['auth']->forgetGuards();
        $this->assertApiError($this->postJson('/api/admin/login', ['identifier' => '0911555001', 'password' => 'secret-123']), 401, 'INVALID_CREDENTIALS');

        $this->actAsOwner();
        $this->patchJson("/api/admin/employees/$id", ['status' => 'active', 'fullName' => 'John B. Kebede'])->assertOk();
        $this->assertSame('John B. Kebede', User::where('phone', '0911555001')->value('name'));
        $this->app['auth']->forgetGuards();
        $this->postJson('/api/admin/login', ['identifier' => '0911555001', 'password' => 'secret-123'])->assertOk();

        $this->actAsOwner();
        $this->getJson('/api/admin/employees?role=makeup_artist&status=active')->assertJsonPath('meta.total', 1);
        $this->getJson('/api/admin/employees?role=cleaner')->assertJsonPath('meta.total', 0);
    }

    public function test_only_the_owner_manages_employees(): void
    {
        $id = $this->createEmployee()->json('data.id');
        $this->app['auth']->forgetGuards();
        $this->assertApiError($this->getJson('/api/admin/employees'), 401, 'UNAUTHENTICATED');

        $this->actAsReceptionist();
        foreach ([['get', '/api/admin/employees'], ['get', "/api/admin/employees/$id"], ['patch', "/api/admin/employees/$id"],
            ['get', '/api/admin/salaries?month=2026-11'], ['get', '/api/admin/employee-invitations'], ['get', '/api/admin/employees/stats']] as [$m, $url]) {
            $this->json($m, $url, ['role' => 'cleaner'])->assertStatus(403);
        }
        // receptionists still see who can be assigned to bookings
        $this->getJson('/api/admin/employees/directory')->assertOk()->assertJsonPath('data.0.name', 'John Bekele');

        // an employee login (staff) gets neither employee, salary nor finance access
        Sanctum::actingAs(User::where('phone', '0911555001')->first(), ['staff']);
        $this->getJson('/api/admin/employees')->assertStatus(403);
        $this->getJson('/api/admin/salaries')->assertStatus(403);
        $this->getJson('/api/admin/finance')->assertStatus(403);
        $this->getJson('/api/admin/employees/directory')->assertStatus(403);
    }

    public function test_invitation_lifecycle_single_use_and_expiry(): void
    {
        $this->actAsOwner();
        $inv = $this->postJson('/api/admin/employee-invitations', [
            'inviteeName' => 'Sara Alemu', 'phone' => '0911666001', 'role' => 'makeup_artist', 'proposedSalary' => 6000,
        ])->assertCreated()->assertJsonPath('data.status', 'pending');
        $token = $inv->json('data.token');
        $this->assertSame(48, strlen($token));
        $this->assertNotSame($token, EmployeeInvitation::first()->getRawOriginal('token_hash'));

        // same phone twice → refused
        $this->assertApiError($this->postJson('/api/admin/employee-invitations', ['inviteeName' => 'Sara', 'phone' => '0911666001', 'role' => 'cleaner', 'proposedSalary' => 1]), 409, 'INVITATION_EXISTS');

        $this->app['auth']->forgetGuards();
        $this->getJson("/api/public/invitations/$token")->assertOk()->assertJsonPath('data.roleLabel', 'Makeup Artist');
        $this->assertApiError($this->postJson("/api/public/invitations/$token/accept", [
            'fullName' => 'Sara Alemu', 'phone' => '0911666999', 'password' => 'joinpass1', 'password_confirmation' => 'joinpass1',
        ]), 400, 'PHONE_MISMATCH');

        $this->postJson("/api/public/invitations/$token/accept", [
            'fullName' => 'Sara Alemu', 'phone' => '0911666001', 'password' => 'joinpass1', 'password_confirmation' => 'joinpass1',
        ])->assertCreated()->assertJsonPath('data.roleLabel', 'Makeup Artist');

        $sara = Employee::where('phone', '0911666001')->firstOrFail();
        $this->assertSame(['makeup_artist', 'active', '2026-11-20'], [$sara->role, $sara->status, $sara->start_date->toDateString()]);
        $this->assertEquals(6000, $sara->salaryRates()->value('amount'));
        $this->assertSame(User::ROLE_STAFF, $sara->user->role);

        // single use
        $this->assertApiError($this->postJson("/api/public/invitations/$token/accept", [
            'fullName' => 'Someone Else', 'phone' => '0911666001', 'password' => 'joinpass1', 'password_confirmation' => 'joinpass1',
        ]), 410, 'INVITATION_INVALID');
        $this->actAsOwner();
        $this->getJson('/api/admin/employee-invitations?status=accepted')->assertJsonPath('data.0.employee.fullName', 'Sara Alemu')->assertJsonPath('data.0.token', null);
    }

    public function test_resend_revoke_and_expiry(): void
    {
        $this->actAsOwner();
        $inv = $this->postJson('/api/admin/employee-invitations', ['inviteeName' => 'Abebe', 'role' => 'cleaner', 'proposedSalary' => 3500, 'expiresInDays' => 2])->assertCreated();
        $id = $inv->json('data.id');
        $old = $inv->json('data.token');

        $new = $this->postJson("/api/admin/employee-invitations/$id/resend")->assertOk()->json('data.token');
        $this->assertNotSame($old, $new);
        $this->app['auth']->forgetGuards();
        $this->assertApiError($this->getJson("/api/public/invitations/$old"), 404, 'INVITATION_INVALID');
        $this->getJson("/api/public/invitations/$new")->assertOk();

        // expiry (resend gives 7 days)
        $this->travel(8)->days();
        $this->assertApiError($this->getJson("/api/public/invitations/$new"), 410, 'INVITATION_INVALID');
        $this->actAsOwner();
        $this->getJson('/api/admin/employee-invitations')->assertJsonPath('data.0.status', 'expired')->assertJsonPath('counts.expired', 1);
        $this->travelBack();

        $this->postJson("/api/admin/employee-invitations/$id/revoke")->assertOk()->assertJsonPath('data.status', 'revoked');
        $this->app['auth']->forgetGuards();
        $this->assertApiError($this->getJson("/api/public/invitations/$new"), 410, 'INVITATION_INVALID');
        $this->actAsOwner();
        $this->assertApiError($this->postJson("/api/admin/employee-invitations/$id/revoke"), 409, 'INVITATION_CLOSED');

        // inviting the phone of an existing employee is refused
        $this->createEmployee();
        $this->assertApiError($this->postJson('/api/admin/employee-invitations', ['inviteeName' => 'John', 'phone' => '0911555001', 'role' => 'cleaner', 'proposedSalary' => 1]), 409, 'PHONE_TAKEN');
    }
}
