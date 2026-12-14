<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\BookingAssignment;
use App\Models\Employee;
use App\Models\User;
use App\Services\AppointmentReminders;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * Employee portals: camera man, makeup artist, cleaner and receptionist each see only what their job needs.
 * "Now" is 2026-11-20 (Addis Ababa).
 */
class EmployeePortalTest extends TestCase
{
    private array $people = [];

    protected function setUp(): void
    {
        parent::setUp();
        foreach ([
            'john' => ['John Bekele', '0911555001', 'camera_man', 8000],
            'dawit' => ['Dawit Haile', '0911555002', 'camera_man', 7500],
            'sara' => ['Sara Alemu', '0911555003', 'makeup_artist', 6000],
            'abebe' => ['Abebe Tola', '0911555004', 'cleaner', 3500],
            'hana' => ['Hana Desta', '0911555005', 'receptionist', 5000],
        ] as $key => [$name, $phone, $role, $salary]) {
            $this->actAsOwner();
            $testPassword = bin2hex(random_bytes(16));
            $this->people[$key] = $this->postJson('/api/admin/employees', [
                'fullName' => $name, 'phone' => $phone, 'role' => $role, 'monthlySalary' => $salary, 'startDate' => '2026-11-01',
                'password' => $testPassword, 'password_confirmation' => $testPassword,
            ])->assertCreated()->json('data.id');
        }
    }

    /** Moves the frozen clock on a minute, so notifications sort newest first. */
    private function tick(): void
    {
        $next = now()->addMinute();
        \Carbon\Carbon::setTestNow($next);
        \Carbon\CarbonImmutable::setTestNow($next->toImmutable());
    }

    private function as(string $key): User
    {
        $user = Employee::findOrFail($this->people[$key])->user;

        return Sanctum::actingAs($user, [$user->role]);
    }

    private function newBooking(array $overrides = []): array
    {
        $this->actAsReceptionist();

        return $this->postJson('/api/admin/bookings', array_merge([
            'customerName' => 'Meron Assefa', 'phone' => '0922000111', 'packageId' => 'paakeejii-2ffaa',
            'eventDate' => '2026-12-15', 'period' => 'morning', 'venue' => 'Skylight Hotel', 'status' => 'confirmed',
            'notes' => 'Drone shots at the garden; natural makeup.',
        ], $overrides))->assertOk()->json('data');
    }

    private function assignmentId(array $booking, string $key): int
    {
        return BookingAssignment::where('booking_id', $booking['id'])->where('employee_id', $this->people[$key])->value('id');
    }

    public function test_camera_man_sees_only_own_work_and_completion_reaches_the_admin(): void
    {
        $a = $this->newBooking(['assignedEmployeeIds' => [$this->people['john'], $this->people['sara']]]);
        $b = $this->newBooking(['customerName' => 'Other Client', 'phone' => '0922000222', 'eventDate' => '2026-12-20']);
        $this->patchJson("/api/admin/bookings/{$b['id']}", ['action' => 'assign_staff', 'employeeIds' => [$this->people['dawit']]])->assertOk()
            ->assertJsonPath('data.assignments.0.employeeName', 'Dawit Haile')
            ->assertJsonPath('data.assigned_staff_names', ['Dawit Haile']);

        // 1. John sees only his own customer, with contact details and requirements but no prices.
        $this->as('john');
        $mine = $this->getJson('/api/admin/me/assignments')->assertOk()->assertJsonCount(1, 'data')->json('data.0');
        $this->assertSame(['Meron Assefa', '0922000111', 'Skylight Hotel', 'Drone shots at the garden; natural makeup.', 'pending'],
            [$mine['booking']['customerName'], $mine['booking']['phone'], $mine['booking']['venue'], $mine['booking']['requirements'], $mine['status']]);
        $this->assertArrayNotHasKey('price', $mine['booking']);
        $this->assertArrayNotHasKey('payments', $mine['booking']);
        $this->getJson('/api/admin/notifications')->assertOk()->assertJsonPath('data.0.kind', 'assignment_new')->assertJsonPath('meta.unread', 1);
        $this->getJson('/api/admin/me/dashboard')->assertOk()
            ->assertJsonPath('data.work.total', 1)->assertJsonPath('data.work.pending', 1)->assertJsonPath('data.work.upcoming.0.booking.bookingCode', $a['booking_code']);

        // 12. … and nothing that belongs to the desk or the admin.
        foreach (['/api/admin/bookings', '/api/admin/customers', '/api/admin/finance/payments', '/api/admin/assignments', '/api/admin/employees', '/api/admin/finance'] as $url) {
            $this->assertApiError($this->getJson($url), 403, 'FORBIDDEN');
        }
        $this->assertApiError($this->patchJson("/api/admin/bookings/{$a['id']}", ['action' => 'mark_completed']), 403, 'FORBIDDEN');

        // 2. John cannot touch Dawit's work, but completes his own.
        $this->tick();
        $this->assertApiError($this->patchJson('/api/admin/me/assignments/'.$this->assignmentId($b, 'dawit'), ['status' => 'completed']), 403, 'FORBIDDEN');
        $this->patchJson('/api/admin/me/assignments/'.$this->assignmentId($a, 'john'), ['status' => 'completed', 'note' => 'Photos delivered to the editor.'])->assertOk()
            ->assertJsonPath('data.status', 'completed')
            ->assertJsonPath('data.completedBy', 'John Bekele')
            ->assertJsonPath('data.completionNote', 'Photos delivered to the editor.');
        $this->assertApiError($this->patchJson('/api/admin/me/assignments/'.$this->assignmentId($a, 'john'), ['status' => 'completed']), 409, 'ALREADY_COMPLETED');
        $this->assertSame('pending', BookingAssignment::find($this->assignmentId($b, 'dawit'))->status);

        // 3. The admin is notified … 4. … and sees who completed it and when.
        $this->actAsOwner();
        $this->getJson('/api/admin/notifications')->assertOk()
            ->assertJsonPath('data.0.kind', 'assignment_completed')
            ->assertJsonPath('data.0.bookingCode', $a['booking_code']);
        $this->assertStringContainsString('John Bekele (Camera Man) completed the photography work', $this->getJson('/api/admin/notifications')->json('data.0.body'));
        $row = collect($this->getJson('/api/admin/bookings')->json('data'))->firstWhere('id', $a['id']);
        $john = collect($row['assignments'])->firstWhere('employeeName', 'John Bekele');
        $this->assertSame(['completed', 'John Bekele', '2026-11-20T06:01:00Z'], [$john['status'], $john['completedBy'], $john['completedAt']]);
        $this->assertSame('pending', collect($row['assignments'])->firstWhere('employeeName', 'Sara Alemu')['status']);

        $tracking = $this->getJson('/api/admin/assignments?employeeId='.$this->people['john'])->assertOk();
        $tracking->assertJsonPath('data.0.status', 'completed')->assertJsonPath('summary.completed', 1)->assertJsonPath('summary.pending', 2);
        $this->assertSame(1, collect($tracking->json('employees'))->firstWhere('fullName', 'John Bekele')['completed']);
        $this->assertTrue(\App\Models\ActivityLog::where('action', 'ASSIGNMENT_COMPLETED')->exists());

        // Completed work stays on the booking.
        $this->assertApiError($this->patchJson("/api/admin/bookings/{$a['id']}", ['action' => 'assign_staff', 'employeeIds' => [$this->people['sara']]]), 409, 'ASSIGNMENT_COMPLETED');
    }

    public function test_double_booking_an_employee_is_refused(): void
    {
        $first = $this->newBooking(['assignedEmployeeIds' => [$this->people['john']]]);
        $before = Booking::count();

        // Same date and period: refused, and the new booking is not saved either.
        $this->assertApiError($this->postJson('/api/admin/bookings', [
            'customerName' => 'Second', 'phone' => '0922000333', 'packageId' => 'paakeejii-2ffaa', 'eventDate' => '2026-12-15',
            'period' => 'full_day', 'status' => 'confirmed', 'assignedEmployeeIds' => [$this->people['john']],
        ]), 409, 'ASSIGNMENT_CONFLICT');
        $this->assertSame($before, Booking::count());

        // Afternoon the same day does not clash with a morning booking.
        $afternoon = $this->newBooking(['phone' => '0922000444', 'period' => 'afternoon', 'assignedEmployeeIds' => [$this->people['john']]]);
        $this->assertCount(1, $afternoon['assignments']);

        // The directory says who is free for a booking; cleaners and receptionists cannot be assigned.
        $evening = $this->newBooking(['phone' => '0922000555', 'period' => 'evening']);
        $dir = collect($this->getJson("/api/admin/employees/directory?bookingId={$evening['id']}")->assertOk()->json('data'))->keyBy('name');
        $this->assertSame([], $dir['John Bekele']['busyWith']);
        $full = $this->newBooking(['phone' => '0922000666', 'period' => 'full_day']);
        $dir = collect($this->getJson("/api/admin/employees/directory?bookingId={$full['id']}")->json('data'))->keyBy('name');
        $this->assertEqualsCanonicalizing([$first['booking_code'], $afternoon['booking_code']], $dir['John Bekele']['busyWith']);
        $this->assertFalse($dir['Abebe Tola']['assignable']);
        $this->assertApiError($this->patchJson("/api/admin/bookings/{$full['id']}", ['action' => 'assign_staff', 'employeeIds' => [$this->people['abebe']]]), 400, 'EMPLOYEE_NOT_ASSIGNABLE');
    }

    public function test_makeup_artist_updates_own_progress_and_hears_about_changes(): void
    {
        $a = $this->newBooking(['assignedEmployeeIds' => [$this->people['sara']]]);
        $other = $this->newBooking(['phone' => '0922000777', 'eventDate' => '2026-12-22', 'assignedEmployeeIds' => [$this->people['john']]]);

        // 6. Sara sees only her booking … 7. … and moves it forward.
        $this->as('sara');
        $this->getJson('/api/admin/me/assignments')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.booking.bookingCode', $a['booking_code']);
        $id = $this->assignmentId($a, 'sara');
        $this->patchJson("/api/admin/me/assignments/$id", ['status' => 'in_progress'])->assertOk()->assertJsonPath('data.status', 'in_progress');
        $this->getJson('/api/admin/me/dashboard')->assertJsonPath('data.work.inProgress', 1);
        $this->assertApiError($this->patchJson('/api/admin/me/assignments/'.$this->assignmentId($other, 'john'), ['status' => 'in_progress']), 403, 'FORBIDDEN');
        $this->patchJson("/api/admin/me/assignments/$id", ['status' => 'paid'])->assertStatus(400);
        // never prices or payments
        $this->assertApiError($this->patchJson("/api/admin/bookings/{$a['id']}", ['action' => 'record_balance', 'amount' => 100]), 403, 'FORBIDDEN');

        // Reschedule and cancellation reach the assigned artist.
        $this->actAsReceptionist();
        $this->tick();
        $this->patchJson("/api/admin/bookings/{$a['id']}", ['action' => 'reschedule', 'newDate' => '2026-12-18'])->assertOk();
        $this->tick();
        $this->patchJson("/api/admin/bookings/{$a['id']}", ['action' => 'cancel', 'reason' => 'Client requested cancellation'])->assertOk();
        $this->as('sara');
        $kinds = collect($this->getJson('/api/admin/notifications')->json('data'))->pluck('kind')->all();
        $this->assertSame(['booking_cancelled', 'booking_rescheduled', 'assignment_new'], $kinds);
        $this->assertApiError($this->patchJson("/api/admin/me/assignments/$id", ['status' => 'completed']), 409, 'BOOKING_CLOSED');
        $this->getJson('/api/admin/me/dashboard')->assertJsonPath('data.work.total', 0)->assertJsonPath('data.work.cancelled', 1);
    }

    public function test_cleaner_has_only_dashboard_notifications_and_salary(): void
    {
        // 5. Cleaner: no bookings, customers, payments, salaries of others or assignments.
        $this->as('abebe');
        foreach (['/api/admin/bookings', '/api/admin/customers', '/api/admin/finance/payments', '/api/admin/salaries', '/api/admin/me/assignments', '/api/admin/employees/directory'] as $url) {
            $this->assertApiError($this->getJson($url), 403, 'FORBIDDEN');
        }
        $this->getJson('/api/admin/me/dashboard')->assertOk()
            ->assertJsonPath('data.employee.roleLabel', 'Cleaner')
            ->assertJsonPath('data.salary.baseSalary', 3500)
            ->assertJsonMissingPath('data.work')
            ->assertJsonMissingPath('data.desk');

        // Owner sends a work instruction to cleaners only.
        $this->as('abebe');
        $this->assertApiError($this->postJson('/api/admin/announcements', ['title' => 'x', 'message' => 'y', 'category' => 'announcement', 'audience' => 'all']), 403, 'FORBIDDEN');
        $this->actAsOwner();
        $this->postJson('/api/admin/announcements', [
            'title' => 'Studio deep clean', 'message' => 'Please clean studio B before 9:00 on Saturday.', 'category' => 'instruction',
            'audience' => 'roles', 'roles' => ['cleaner'],
        ])->assertCreated()->assertJsonPath('data.sent', 1);
        $this->postJson('/api/admin/announcements', ['title' => 'Holiday', 'message' => 'Closed on Monday.', 'category' => 'announcement', 'audience' => 'all'])
            ->assertCreated()->assertJsonPath('data.sent', 6); // 5 employees + the built-in receptionist login

        $this->as('abebe');
        $this->getJson('/api/admin/me/dashboard')->assertJsonPath('data.instructions.0.title', 'Studio deep clean')->assertJsonPath('data.unreadNotifications', 2);
        $this->as('john');
        $this->assertSame(['Holiday'], collect($this->getJson('/api/admin/notifications')->json('data'))->pluck('title')->all());
    }

    public function test_receptionist_manages_customers_bookings_and_customer_payments(): void
    {
        // A receptionist employee signs in with the receptionist role.
        $hana = $this->as('hana');
        $this->assertSame(User::ROLE_RECEPTIONIST, $hana->role);
        $this->getJson('/api/admin/me')->assertJsonPath('data.user.employeeRole', 'receptionist');

        // 8. Customers: register, duplicate refused, search, update contact (bookings follow), history.
        $c = $this->postJson('/api/admin/customers', ['fullName' => 'Liya Tesfaye', 'phone' => '0933111222', 'telegramUsername' => '@liya_t'])
            ->assertCreated()->assertJsonPath('data.telegramUsername', 'liya_t')->assertJsonPath('data.bookingsCount', 0)->json('data');
        $this->assertApiError($this->postJson('/api/admin/customers', ['fullName' => 'Liya again', 'phone' => '0933111222']), 409, 'CUSTOMER_EXISTS');
        $this->getJson('/api/admin/customers?search=liya')->assertOk()->assertJsonPath('meta.total', 1);
        $this->getJson('/api/admin/customers?search=3311')->assertOk()->assertJsonPath('data.0.id', $c['id']);

        $this->as('hana');
        $booking = $this->postJson('/api/admin/bookings', [
            'customerName' => 'Liya Tesfaye', 'phone' => '0933111222', 'packageId' => 'paakeejii-2ffaa', 'eventDate' => '2026-12-28',
            'period' => 'afternoon', 'status' => 'confirmed', 'depositPaid' => 5000, 'assignedEmployeeIds' => [$this->people['john']],
        ])->assertOk()->json('data');
        $this->assertSame($c['id'], Booking::find($booking['id'])->customer_id);

        $this->tick();
        $this->patchJson("/api/admin/customers/{$c['id']}", ['phone' => '0933111999'])->assertOk()->assertJsonPath('data.phone', '0933111999')
            ->assertJsonPath('data.bookings.0.bookingCode', $booking['booking_code'])
            ->assertJsonPath('data.bookings.0.received', 5000);
        $this->assertSame('0933111999', Booking::find($booking['id'])->phone);
        $this->as('john');
        $this->assertSame('Customer contact updated', $this->getJson('/api/admin/notifications')->json('data.0.title'));

        // Booking information and rescheduling.
        $this->as('hana');
        $this->patchJson("/api/admin/bookings/{$booking['id']}", ['action' => 'update_details', 'venue' => 'Hilton Addis', 'notes' => 'Bride wants soft glam.'])
            ->assertOk()->assertJsonPath('data.venue', 'Hilton Addis');

        // 9. Customer payments: ledger + recording, while the owner allows it.
        $this->getJson('/api/admin/finance/payments')->assertOk();
        $this->getJson('/api/admin/staff-permissions')->assertJsonPath('data.canRecordPayments', true);
        $this->patchJson("/api/admin/bookings/{$booking['id']}", ['action' => 'record_balance', 'amount' => 1000])->assertOk();
        $this->actAsOwner();
        $this->putJson('/api/admin/staff-permissions', ['receptionist_can_record_payments' => false])->assertOk();
        $this->as('hana');
        $this->assertApiError($this->patchJson("/api/admin/bookings/{$booking['id']}", ['action' => 'record_balance', 'amount' => 1000]), 403, 'PAYMENTS_NOT_AUTHORIZED');
        $this->assertApiError($this->putJson('/api/admin/staff-permissions', ['receptionist_can_record_payments' => true]), 403, 'FORBIDDEN');

        // Never salary management or the business finance reports.
        foreach (['/api/admin/finance', '/api/admin/reports', '/api/admin/salaries', '/api/admin/employees', '/api/admin/employees/stats', '/api/admin/activity-log'] as $url) {
            $this->assertApiError($this->getJson($url), 403, 'FORBIDDEN');
        }

        $desk = $this->getJson('/api/admin/me/dashboard')->assertOk()->json('data.desk');
        $this->assertGreaterThanOrEqual(1, $desk['totalCustomers']);
        $this->assertSame('Liya Tesfaye', $desk['recentCustomers'][0]['fullName']);
        $this->assertArrayHasKey('balancesDueAmount', $desk['payments']);
    }

    public function test_salary_is_own_and_read_only(): void
    {
        $this->actAsOwner();
        $nov = collect($this->getJson('/api/admin/salaries?month=2026-11')->json('data.rows'))->firstWhere('employeeId', $this->people['john']);
        $this->postJson("/api/admin/salaries/{$nov['salaryMonthId']}/transactions", ['type' => 'advance', 'amount' => 3000, 'date' => '2026-11-10', 'method' => 'cash'])->assertCreated();

        // 10. Every employee sees their own salary.
        $this->as('john');
        $this->getJson('/api/admin/me/salary')->assertOk()
            ->assertJsonPath('data.employee.fullName', 'John Bekele')
            ->assertJsonPath('data.monthlySalary', 8000)
            ->assertJsonPath('data.record.paid', 3000)
            ->assertJsonPath('data.record.remaining', 5000)
            ->assertJsonPath('data.transactions.0.type', 'advance')
            ->assertJsonPath('data.history.0.month', '2026-11');
        foreach (['sara', 'abebe', 'hana'] as $key) {
            $this->as($key);
            $this->getJson('/api/admin/me/salary')->assertOk()->assertJsonPath('data.employee.id', $this->people[$key])->assertJsonPath('data.record.paid', 0);
        }

        // 11. Nobody reaches another employee's salary, and nobody records salary for themselves.
        $this->as('john');
        $this->assertApiError($this->getJson("/api/admin/employees/{$this->people['sara']}/salary-month?month=2026-11"), 403, 'FORBIDDEN');
        $this->assertApiError($this->getJson('/api/admin/salaries?month=2026-11'), 403, 'FORBIDDEN');
        $this->assertApiError($this->postJson("/api/admin/salaries/{$nov['salaryMonthId']}/transactions", ['type' => 'payment', 'amount' => 5000, 'date' => '2026-11-20']), 403, 'FORBIDDEN');
        $this->getJson('/api/admin/me/salary?employeeId='.$this->people['sara'])->assertJsonPath('data.employee.fullName', 'John Bekele');
        $this->assertApiError($this->getJson('/api/admin/me/salary?month=2026-12'), 400, 'MONTH_IN_FUTURE');

        // The built-in receptionist account has no employee record: no salary shown.
        $this->actAsReceptionist();
        $this->getJson('/api/admin/me/salary')->assertOk()->assertJsonPath('data', null);
    }

    public function test_notifications_are_private_and_reminders_go_out_once(): void
    {
        $this->newBooking(['eventDate' => '2026-11-21', 'assignedEmployeeIds' => [$this->people['john']]]);
        $this->tick();

        $this->assertGreaterThan(0, app(AppointmentReminders::class)->run());
        $this->assertSame(0, app(AppointmentReminders::class)->run(), 'once per day');

        $this->as('john');
        $list = $this->getJson('/api/admin/notifications')->assertOk();
        $this->assertSame('appointment_reminder', $list->json('data.0.kind'));
        $this->assertSame(2, $list->json('meta.unread'));
        $this->postJson('/api/admin/notifications/'.$list->json('data.0.id').'/read')->assertOk();
        $this->getJson('/api/admin/notifications/unread-count')->assertJsonPath('data.unread', 1);
        $mine = $list->json('data.1.id');

        // Someone else's notification cannot be read or marked.
        $this->as('sara');
        $this->postJson("/api/admin/notifications/$mine/read")->assertStatus(404);
        $this->postJson('/api/admin/notifications/read-all')->assertOk();
        $this->as('john');
        $this->getJson('/api/admin/notifications/unread-count')->assertJsonPath('data.unread', 1);

        // The desk got the reminder too.
        $this->actAsReceptionist();
        $this->assertContains('appointment_reminder', collect($this->getJson('/api/admin/notifications')->json('data'))->pluck('kind')->all());
    }
}
