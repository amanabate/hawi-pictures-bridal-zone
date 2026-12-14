<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\SiteSetting;
use App\Services\ActivityLogger;
use App\Support\StaffPermissions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Settings → Staff permissions (owner changes; receptionists read their own switches). */
class StaffPermissionController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json(['success' => true, 'data' => StaffPermissions::all() + [
            'canRecordPayments' => StaffPermissions::canRecordPayments($request->user()),
        ]]);
    }

    public function update(Request $request, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate(['receptionist_can_record_payments' => ['required', 'boolean']]);
        $before = StaffPermissions::all();
        SiteSetting::put(StaffPermissions::KEY, array_merge($before, $data), $request->user()->id);
        $logger->log('STAFF_PERMISSIONS_UPDATED', 'Staff Permissions Updated', 'system', 'site_settings', StaffPermissions::KEY,
            $data['receptionist_can_record_payments'] ? 'Receptionists may record customer payments.' : 'Receptionists may no longer record customer payments.',
            $before, StaffPermissions::all());

        return $this->show($request);
    }
}
