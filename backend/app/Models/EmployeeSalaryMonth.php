<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One employee's salary for one month (unique per employee and month). */
class EmployeeSalaryMonth extends Model
{
    protected $fillable = ['employee_id', 'month', 'base_salary'];

    protected function casts(): array
    {
        return ['month' => 'date:Y-m-d', 'base_salary' => 'float'];
    }

    public function employee(): BelongsTo
    {
        return $this->belongsTo(Employee::class);
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(SalaryTransaction::class, 'salary_month_id');
    }
}
