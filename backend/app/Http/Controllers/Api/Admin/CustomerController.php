<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\Booking;
use App\Models\Customer;
use App\Services\ActivityLogger;
use App\Services\StudioNotifier;
use App\Support\ContactInput;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Customers (owner and receptionist): register, search, update contact details, booking history. */
class CustomerController extends Controller
{
    public function __construct(private readonly ActivityLogger $logger, private readonly StudioNotifier $notifier) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'page' => ['nullable', 'integer', 'min:1'],
            'perPage' => ['nullable', 'in:10,25,50'],
        ]);
        $search = trim((string) ($data['search'] ?? ''));
        $digits = preg_replace('/\D/', '', $search);
        $perPage = (int) ($data['perPage'] ?? 25);

        $query = Customer::query()
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->where('full_name', 'like', "%{$search}%")
                ->orWhere('telegram_username', 'like', '%'.ltrim($search, '@').'%')
                ->orWhere('email', 'like', "%{$search}%")
                ->when(strlen($digits) >= 3, fn ($q) => $q->orWhere('phone', 'like', "%{$digits}%"))))
            ->withCount('bookings')
            ->withMax('bookings', 'event_date')
            ->orderByDesc('updated_at')->orderByDesc('id');
        $total = (clone $query)->count();
        $lastPage = max(1, (int) ceil($total / $perPage));
        $page = min(max(1, (int) ($data['page'] ?? 1)), $lastPage);

        return response()->json([
            'success' => true,
            'data' => $query->forPage($page, $perPage)->get()->map(fn (Customer $c) => $this->row($c))->values(),
            'meta' => ['page' => $page, 'perPage' => $perPage, 'total' => $total, 'lastPage' => $lastPage],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request, true);
        $phone = ContactInput::phone($data['phone']);
        if ($existing = Customer::where('phone', $phone)->first()) {
            throw new ApiException('CUSTOMER_EXISTS', "{$existing->full_name} is already registered with this phone number.", 409, 'validation.duplicate');
        }

        $customer = Customer::create([
            'full_name' => trim($data['fullName']),
            'phone' => $phone,
            'telegram_username' => ContactInput::telegram($data['telegramUsername'] ?? null),
            'email' => $this->email($data['email'] ?? null),
            'notes' => trim((string) ($data['notes'] ?? '')) ?: null,
            'created_by' => $request->user()->id,
        ]);
        $this->logger->log('CUSTOMER_CREATED', 'Customer Registered', 'bookings', 'customers', (string) $customer->id,
            "{$customer->full_name} ({$customer->phone}) registered by {$request->user()->name}.");

        return response()->json(['success' => true, 'data' => $this->detail($customer)], 201);
    }

    public function show(Customer $customer): JsonResponse
    {
        return response()->json(['success' => true, 'data' => $this->detail($customer)]);
    }

    /** Contact details change on the customer and on their bookings (so the team always has the right number). */
    public function update(Request $request, Customer $customer): JsonResponse
    {
        $data = $this->validated($request, false);
        $before = $customer->only(['full_name', 'phone', 'telegram_username', 'email', 'notes']);

        $phone = array_key_exists('phone', $data) ? ContactInput::phone($data['phone']) : $customer->phone;
        if ($phone !== $customer->phone && Customer::where('phone', $phone)->exists()) {
            throw new ApiException('CUSTOMER_EXISTS', 'Another customer is already registered with this phone number.', 409, 'validation.duplicate');
        }

        DB::transaction(function () use ($customer, $data, $phone) {
            $customer->fill([
                'full_name' => array_key_exists('fullName', $data) ? trim($data['fullName']) : $customer->full_name,
                'phone' => $phone,
                'telegram_username' => array_key_exists('telegramUsername', $data) ? ContactInput::telegram($data['telegramUsername']) : $customer->telegram_username,
                'email' => array_key_exists('email', $data) ? $this->email($data['email']) : $customer->email,
                'notes' => array_key_exists('notes', $data) ? (trim((string) $data['notes']) ?: null) : $customer->notes,
            ])->save();

            $customer->bookings()->update([
                'customer_name' => $customer->full_name,
                'phone' => $customer->phone,
                'telegram_username' => $customer->telegram_username,
                'phone_only' => $customer->telegram_username === null,
            ]);
        });

        $after = $customer->only(array_keys($before));
        $changed = array_keys(array_filter($after, fn ($v, $k) => (string) $v !== (string) $before[$k], ARRAY_FILTER_USE_BOTH));
        if ($changed) {
            $this->logger->log('CUSTOMER_UPDATED', 'Customer Updated', 'bookings', 'customers', (string) $customer->id,
                sprintf('%s: changed %s.', $customer->full_name, str_replace('_', ' ', implode(', ', $changed))),
                array_intersect_key($before, array_flip($changed)), array_intersect_key($after, array_flip($changed)));

            $line = sprintf('%s: contact details updated (%s).', $customer->full_name, str_replace('_', ' ', implode(', ', $changed)));
            $this->notifier->send($this->notifier->bookingDesk($request->user()), 'customer_updated', 'Customer updated', $line, ['customerId' => $customer->id]);
            // The team working on this customer's upcoming bookings needs the new contact details.
            $customer->bookings()->active()->whereDate('event_date', '>=', StudioClock::today())->get()
                ->each(fn (Booking $b) => $this->notifier->send($this->notifier->assignedUsers($b), 'assignment_changed', 'Customer contact updated',
                    sprintf('%s: phone %s%s.', StudioNotifier::bookingLine($b), $b->phone, $b->telegram_username ? ', Telegram @'.$b->telegram_username : ''),
                    StudioNotifier::bookingExtra($b)));
        }

        return response()->json(['success' => true, 'data' => $this->detail($customer->fresh())]);
    }

    private function validated(Request $request, bool $creating): array
    {
        $req = $creating ? 'required' : 'sometimes';

        return $request->validate([
            'fullName' => [$req, 'string', 'max:255'],
            'phone' => [$req, 'string', 'max:20'],
            'telegramUsername' => ['sometimes', 'nullable', 'string', 'max:64'],
            'email' => ['sometimes', 'nullable', 'email', 'max:255'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);
    }

    private function email(?string $email): ?string
    {
        $email = mb_strtolower(trim((string) $email));

        return $email === '' ? null : $email;
    }

    private function row(Customer $c): array
    {
        return [
            'id' => $c->id,
            'fullName' => $c->full_name,
            'phone' => $c->phone,
            'telegramUsername' => $c->telegram_username,
            'email' => $c->email,
            'notes' => $c->notes,
            'bookingsCount' => (int) ($c->bookings_count ?? $c->bookings()->count()),
            'lastEventDate' => isset($c->bookings_max_event_date) ? substr((string) $c->bookings_max_event_date, 0, 10) : null,
            'createdAt' => $c->created_at?->toIso8601ZuluString(),
        ];
    }

    /** Profile and booking history, with each booking's price, what was received and what is left. */
    private function detail(Customer $c): array
    {
        $bookings = $c->bookings()->with(['payments', 'assignments.employee'])->orderByDesc('event_date')->get();

        return $this->row($c->loadCount('bookings')) + [
            'bookings' => $bookings->map(function (Booking $b) {
                $verified = $b->payments->where('status', 'verified');
                $received = round($verified->whereIn('kind', ['deposit', 'balance'])->sum('amount') - $verified->where('kind', 'refund')->sum('amount'), 2);

                return [
                    'id' => $b->id,
                    'bookingCode' => $b->booking_code,
                    'packageName' => $b->package_name_snapshot,
                    'eventDate' => $b->event_date->toDateString(),
                    'period' => $b->period,
                    'timeOfDay' => $b->time_of_day,
                    'venue' => $b->venue,
                    'status' => $b->status,
                    'paymentStatus' => $b->payment_status,
                    'price' => (float) $b->package_price_snapshot,
                    'received' => $received,
                    'remaining' => in_array($b->status, ['cancelled', 'rejected', 'expired'], true) ? 0 : max(0, round((float) $b->package_price_snapshot - $received, 2)),
                    'team' => $b->assignments->map(fn ($a) => ['name' => $a->employee?->full_name, 'role' => $a->role, 'status' => $a->status])->values(),
                ];
            })->values(),
        ];
    }
}
