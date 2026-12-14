<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * advance / payment / withdrawal = money paid out to the employee (counted once in "paid");
 * adjustment = change to what is owed for the month (+ bonus, − deduction), with a reason.
 */
class SalaryTransaction extends Model
{
    use HasUuids;

    public const TYPES = ['advance', 'payment', 'withdrawal', 'adjustment'];

    public const PAYOUT_TYPES = ['advance', 'payment', 'withdrawal'];

    protected $fillable = ['salary_month_id', 'employee_id', 'type', 'amount', 'transaction_date', 'method', 'description', 'request_id', 'recorded_by'];

    protected function casts(): array
    {
        return ['amount' => 'float', 'transaction_date' => 'date:Y-m-d'];
    }

    public function salaryMonth(): BelongsTo
    {
        return $this->belongsTo(EmployeeSalaryMonth::class, 'salary_month_id');
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by');
    }
}
