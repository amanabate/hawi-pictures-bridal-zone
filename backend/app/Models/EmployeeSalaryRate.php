<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One salary an employee has had, from a date on. Rows are only added, never edited. */
class EmployeeSalaryRate extends Model
{
    protected $fillable = ['employee_id', 'amount', 'effective_from', 'reason', 'created_by'];

    protected function casts(): array
    {
        return ['amount' => 'float', 'effective_from' => 'date:Y-m-d'];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
