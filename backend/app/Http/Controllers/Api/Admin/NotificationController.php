<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\StudioNotifier;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Notifications\DatabaseNotification;
use Illuminate\Validation\Rule;

/** Every login's own notification inbox, and owner announcements. */
class NotificationController extends Controller
{
    public const ANNOUNCEMENT_KINDS = ['announcement', 'instruction', 'schedule_reminder'];

    /** Own notifications, newest first. Filter: unread=true. */
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate(['page' => ['nullable', 'integer', 'min:1'], 'unread' => ['nullable', 'in:true,false']]);
        $user = $request->user();
        $perPage = 20;
        $query = ($data['unread'] ?? null) === 'true' ? $user->unreadNotifications() : $user->notifications();
        $total = (clone $query)->count();
        $page = max(1, (int) ($data['page'] ?? 1));

        return response()->json([
            'success' => true,
            'data' => $query->latest()->forPage($page, $perPage)->get()->map(fn ($n) => self::present($n))->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'hasMore' => $page * $perPage < $total, 'unread' => $user->unreadNotifications()->count()],
        ]);
    }

    public function unreadCount(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => ['unread' => $request->user()->unreadNotifications()->count()]]);
    }

    public function read(Request $request, string $id): JsonResponse
    {
        // Only the signed-in person's own notifications can be found here.
        $notification = $request->user()->notifications()->whereKey($id)->firstOrFail();
        $notification->markAsRead();

        return response()->json(['success' => true, 'data' => self::present($notification)]);
    }

    public function readAll(Request $request): JsonResponse
    {
        $request->user()->unreadNotifications()->update(['read_at' => now()]);

        return response()->json(['success' => true, 'data' => ['unread' => 0]]);
    }

    /**
     * Owner sends an announcement, work instruction or schedule reminder.
     * audience: all (every employee and receptionist login) | roles (by job) | employees (chosen people).
     */
    public function announce(Request $request, StudioNotifier $notifier, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'title' => ['required', 'string', 'max:120'],
            'message' => ['required', 'string', 'max:2000'],
            'category' => ['required', Rule::in(self::ANNOUNCEMENT_KINDS)],
            'audience' => ['required', Rule::in(['all', 'roles', 'employees'])],
            'roles' => ['required_if:audience,roles', 'array'],
            'roles.*' => [Rule::in(Employee::ROLES)],
            'employeeIds' => ['required_if:audience,employees', 'array'],
            'employeeIds.*' => ['integer'],
        ]);

        $employees = Employee::where('status', 'active')->whereNotNull('user_id')
            ->when($data['audience'] === 'roles', fn ($q) => $q->whereIn('role', $data['roles']))
            ->when($data['audience'] === 'employees', fn ($q) => $q->whereIn('id', $data['employeeIds']));
        $users = User::whereIn('id', $employees->pluck('user_id'))->get();
        // Receptionist logins without an employee profile (the built-in desk account) hear what receptionists hear.
        if ($data['audience'] === 'all' || ($data['audience'] === 'roles' && in_array('receptionist', $data['roles'], true))) {
            $users = $users->merge(User::where('role', User::ROLE_RECEPTIONIST)->where('is_active', true)->get());
        }
        $users = $users->reject(fn (User $u) => $u->is($request->user()));

        $sent = $notifier->send($users, $data['category'], trim($data['title']), trim($data['message']), ['from' => $request->user()->name]);
        $logger->log('ANNOUNCEMENT_SENT', 'Announcement Sent', 'system', 'notifications', $data['category'],
            sprintf('"%s" sent to %d %s.', trim($data['title']), $sent, $sent === 1 ? 'person' : 'people'));

        return response()->json(['success' => true, 'data' => ['sent' => $sent]], 201);
    }

    public static function present(DatabaseNotification $n): array
    {
        $d = $n->data;

        return [
            'id' => $n->id,
            'kind' => $d['kind'] ?? $n->type,
            'title' => $d['title'] ?? '',
            'body' => $d['body'] ?? '',
            'bookingId' => $d['bookingId'] ?? null,
            'bookingCode' => $d['bookingCode'] ?? null,
            'from' => $d['from'] ?? null,
            'createdAt' => $n->created_at?->toIso8601ZuluString(),
            'readAt' => $n->read_at?->toIso8601ZuluString(),
        ];
    }
}
