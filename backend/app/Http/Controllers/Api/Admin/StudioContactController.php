<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiException;
use App\Http\Controllers\Controller;
use App\Models\SiteSetting;
use App\Services\ActivityLogger;
use App\Support\StudioContact;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Owner edits the studio phone numbers and deposit accounts. The public site
 * reads them from GET /api/public/settings/public.
 */
class StudioContactController extends Controller
{
    public function update(Request $request, ActivityLogger $logger): JsonResponse
    {
        $data = $request->validate([
            'phones' => ['required', 'array', 'size:2'],
            'phones.*.label' => ['required', 'string', 'max:60'],
            'phones.*.number' => ['required', 'string', 'max:20'],
            'accounts' => ['required', 'array', 'min:1', 'max:6'],
            'accounts.*.provider' => ['required', 'distinct', Rule::in(StudioContact::PROVIDERS)],
            'accounts.*.accountName' => ['required', 'string', 'max:120'],
            'accounts.*.accountNumber' => ['required', 'string', 'max:40', 'regex:/^[0-9][0-9 \-]*$/'],
        ], [
            'phones.size' => 'Exactly two phone numbers are required.',
            'accounts.*.provider.distinct' => 'Each bank or wallet can only be listed once.',
            'accounts.*.accountNumber.regex' => 'Account numbers may only contain digits, spaces and dashes.',
        ]);

        $phones = [];
        foreach ($data['phones'] as $i => $phone) {
            $number = StudioContact::normalisePhone($phone['number']);
            if ($number === null) {
                throw new ApiException(
                    'INVALID_PHONE',
                    sprintf('Phone %d must be a 10-digit Ethiopian number, e.g. 0988018016.', $i + 1),
                    400,
                    'validation.phone_invalid'
                );
            }
            $phones[] = ['label' => trim($phone['label']), 'number' => $number];
        }

        $accounts = array_map(fn ($a) => [
            'provider' => $a['provider'],
            'accountName' => trim($a['accountName']),
            'accountNumber' => trim(preg_replace('/\s+/', ' ', $a['accountNumber'])),
        ], $data['accounts']);

        $before = ['phones' => StudioContact::phones(), 'accounts' => StudioContact::accounts()];
        $userId = $request->user()->id;
        SiteSetting::put(StudioContact::PHONES_KEY, $phones, $userId);
        SiteSetting::put(StudioContact::ACCOUNTS_KEY, $accounts, $userId);

        $logger->log(
            'STUDIO_CONTACT_UPDATED', 'Phone Numbers & Deposit Accounts Updated', 'system', 'site_settings', StudioContact::ACCOUNTS_KEY,
            sprintf('Phones: %s. Deposit accounts: %s.',
                implode(', ', array_column($phones, 'number')),
                implode(', ', array_map(fn ($a) => "{$a['provider']} {$a['accountNumber']}", $accounts))
            ),
            $before, ['phones' => $phones, 'accounts' => $accounts]
        );

        return response()->json(['success' => true, 'data' => ['contact_phones' => $phones, 'deposit_accounts' => $accounts]]);
    }
}
