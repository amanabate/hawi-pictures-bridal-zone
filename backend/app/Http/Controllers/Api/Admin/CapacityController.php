<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\BlockedDate;
use App\Models\CapacityOverride;
use App\Models\CapacityRule;
use App\Models\User;
use App\Services\ActivityLogger;
use App\Services\CapacityService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class CapacityController extends Controller
{
    /** Actions open to receptionists; everything else is owner-only. */
    private const RECEPTIONIST_ACTIONS = ['block_date', 'unblock_date', 'update_templates'];

    public function __construct(
        private readonly CapacityService $capacity,
        private readonly ActivityLogger $logger,
    ) {}

    public function show(): JsonResponse
    {
        $rules = CapacityRule::current();

        return response()->json(['success' => true, 'data' => [
            'rules' => $rules->toArray() + ['default_per_period' => $rules->periodLimit('full_day')],
            'overrides' => CapacityOverride::orderBy('date')->get(),
            'blockedDates' => BlockedDate::orderBy('date')->get(),
            'settings' => $this->capacity->settings(),
        ]]);
    }

    /**
     * {action: update_rules | update_templates | set_override | delete_override | block_date | unblock_date, ...}
     */
    public function update(Request $request): JsonResponse
    {
        $action = (string) $request->input('action');
        /** @var User $user */
        $user = $request->user();
        if (! $user->isOwner() && ! in_array($action, self::RECEPTIONIST_ACTIONS, true)) {
            throw new ApiException('FORBIDDEN', 'Only the Studio Owner can change capacity limits.', 403, 'errors.forbidden');
        }

        DB::transaction(fn () => match ($action) {
            'update_rules' => $this->updateRules($request),
            'update_templates' => $this->updateTemplates($request),
            'set_override' => $this->setOverride($request),
            'delete_override' => $this->deleteOverride($request),
            'block_date' => $this->blockDate($request),
            'unblock_date' => $this->unblockDate($request),
            default => throw new ApiException('INVALID_ACTION', 'Unknown capacity action.', 400, 'errors.invalid_action'),
        });

        return response()->json(['success' => true, 'data' => ['settings' => $this->capacity->settings()]]);
    }

    private function updateRules(Request $request): void
    {
        $data = $request->validate([
            'defaultPerDay' => ['sometimes', 'integer', 'min:1', 'max:50'],
            'defaultPerPeriod' => ['sometimes', 'integer', 'min:0', 'max:50'],
            'defaultPeriodLimits' => ['sometimes', 'array'],
            'defaultPeriodLimits.morning' => ['required_with:defaultPeriodLimits', 'integer', 'min:0', 'max:50'],
            'defaultPeriodLimits.afternoon' => ['required_with:defaultPeriodLimits', 'integer', 'min:0', 'max:50'],
            'defaultPeriodLimits.evening' => ['required_with:defaultPeriodLimits', 'integer', 'min:0', 'max:50'],
            'perWeekday' => ['sometimes', 'array'],
            'perWeekday.*' => ['integer', 'min:0', 'max:50'],
            'expirationHours' => ['sometimes', 'integer', 'min:1', 'max:720'],
            'serviceLimits' => ['sometimes', 'array'],
            'serviceLimits.*' => ['integer', 'min:0', 'max:100'],
            'telegramTemplates' => ['sometimes', 'array'],
            'telegramTemplates.*' => ['string', 'max:4000'],
        ]);

        $rules = CapacityRule::current();
        $before = $rules->toArray();

        if (isset($data['defaultPerDay'])) {
            $rules->default_per_day = $data['defaultPerDay'];
        }
        if (isset($data['defaultPerPeriod'])) {
            $rules->morning_limit = $rules->afternoon_limit = $rules->evening_limit = $data['defaultPerPeriod'];
        }
        if (isset($data['defaultPeriodLimits'])) {
            $rules->morning_limit = $data['defaultPeriodLimits']['morning'];
            $rules->afternoon_limit = $data['defaultPeriodLimits']['afternoon'];
            $rules->evening_limit = $data['defaultPeriodLimits']['evening'];
        }
        if (isset($data['perWeekday'])) {
            $weekday = [];
            foreach (range(0, 6) as $day) {
                $weekday[(string) $day] = (int) ($data['perWeekday'][$day] ?? $data['perWeekday'][(string) $day] ?? $rules->per_weekday[(string) $day] ?? $rules->default_per_day);
            }
            $rules->per_weekday = $weekday;
        }
        if (isset($data['expirationHours'])) {
            $rules->expiration_hours = $data['expirationHours'];
        }
        if (isset($data['serviceLimits'])) {
            $rules->service_limits = array_map('intval', $data['serviceLimits']) + ($rules->service_limits ?? []);
        }
        if (isset($data['telegramTemplates'])) {
            $rules->telegram_templates = $data['telegramTemplates'] + ($rules->telegram_templates ?? []);
        }
        $rules->save();

        $this->logger->log(
            'CAPACITY_RULES_UPDATED', 'Capacity Rules Updated', 'bookings', 'capacity_rules', 'default',
            'Updated studio capacity limits and booking hold settings.', $before, $rules->toArray()
        );
    }

    private function updateTemplates(Request $request): void
    {
        $data = $request->validate([
            'telegramTemplates' => ['required', 'array'],
            'telegramTemplates.en' => ['sometimes', 'string', 'max:4000'],
            'telegramTemplates.om' => ['sometimes', 'string', 'max:4000'],
            'telegramTemplates.am' => ['sometimes', 'string', 'max:4000'],
        ]);

        $rules = CapacityRule::current();
        $before = $rules->telegram_templates;
        $rules->telegram_templates = array_intersect_key($data['telegramTemplates'], array_flip(['en', 'om', 'am'])) + $before;
        $rules->save();

        $this->logger->log(
            'TELEGRAM_TEMPLATES_UPDATED', 'Telegram Templates Updated', 'system', 'capacity_rules', 'default',
            'Updated client notification message templates.', $before, $rules->telegram_templates
        );
    }

    private function setOverride(Request $request): void
    {
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'maxPerDay' => ['required', 'integer', 'min:0', 'max:50'],
            'maxPerPeriod' => ['nullable', 'integer', 'min:0', 'max:50'],
            'note' => ['nullable', 'string', 'max:1000'],
        ], ['date.required' => 'Date and max capacity are required.', 'maxPerDay.required' => 'Date and max capacity are required.']);

        $before = CapacityOverride::find($data['date'])?->toArray();
        $override = CapacityOverride::updateOrCreate(['date' => $data['date']], [
            'max_per_day' => $data['maxPerDay'],
            'max_per_period' => $data['maxPerPeriod'] ?? null,
            'note' => $data['note'] ?? null,
        ]);

        $this->logger->log(
            'CAPACITY_OVERRIDE_SET', 'Capacity Override Set', 'bookings', 'capacity_overrides', $data['date'],
            "Set capacity for {$data['date']} to {$data['maxPerDay']} event(s)".(! empty($data['note']) ? " ({$data['note']})" : '').'.',
            $before, $override->toArray()
        );
    }

    private function deleteOverride(Request $request): void
    {
        $date = $request->validate(['date' => ['required', 'date_format:Y-m-d']])['date'];
        $override = CapacityOverride::find($date);
        if (! $override) {
            return;
        }
        $override->delete();

        $this->logger->log(
            'CAPACITY_OVERRIDE_REMOVED', 'Capacity Override Removed', 'bookings', 'capacity_overrides', $date,
            "Removed capacity override for $date.", $override->toArray()
        );
    }

    private function blockDate(Request $request): void
    {
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
            'reason' => ['required', 'string', 'max:1000'],
        ], ['date.required' => 'Date and reason are required to block a date.', 'reason.required' => 'Date and reason are required to block a date.']);

        $blocked = BlockedDate::updateOrCreate(['date' => $data['date']], ['reason' => $data['reason']]);

        $this->logger->log(
            'DATE_BLOCKED', 'Date Blocked', 'bookings', 'blocked_dates', $data['date'],
            "Blocked {$data['date']}: {$data['reason']}", null, $blocked->toArray()
        );
    }

    private function unblockDate(Request $request): void
    {
        $date = $request->validate(['date' => ['required', 'date_format:Y-m-d']])['date'];
        $blocked = BlockedDate::where('date', $date)->first();
        if (! $blocked) {
            return;
        }
        $blocked->delete();

        $this->logger->log(
            'DATE_UNBLOCKED', 'Date Unblocked', 'bookings', 'blocked_dates', $date,
            "Unblocked $date.", $blocked->toArray()
        );
    }
}
