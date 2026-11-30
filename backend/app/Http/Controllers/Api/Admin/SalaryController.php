<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Models\Employee;
use App\Models\EmployeeSalaryMonth;
use App\Models\SalaryTransaction;
use App\Services\SalaryService;
use App\Support\StudioClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** My Employees → Salary Management (owner only). */
class SalaryController extends Controller
{
    public function __construct(private readonly SalaryService $salaries) {}

    /** Opens the month (creating missing records once) and returns rows + summary. */
    public function month(Request $request): JsonResponse
    {
        $month = (string) $request->query('month', StudioClock::now()->format('Y-m'));

        return response()->json(['success' => true, 'data' => $this->salaries->monthOverview($month)]);
    }

    public function employeeMonth(Request $request, Employee $employee): JsonResponse
    {
        $month = (string) $request->query('month', StudioClock::now()->format('Y-m'));

        return response()->json(['success' => true, 'data' => $this->salaries->employeeMonth($employee, $month)]);
    }

    public function record(Request $request, EmployeeSalaryMonth $salaryMonth): JsonResponse
    {
        $data = $request->validate([
            'type' => ['required', Rule::in(SalaryTransaction::TYPES)],
            'amount' => ['required', 'numeric', 'between:-10000000,10000000'],
            'date' => ['required', 'date_format:Y-m-d'],
            'method' => ['nullable', 'string', 'max:32'],
            'description' => ['nullable', 'string', 'max:1000'],
            'requestId' => ['nullable', 'uuid'],
        ]);
        $this->salaries->record($salaryMonth, $data, $request->user());

        return response()->json(['success' => true, 'data' => $this->salaries->employeeMonth(
            $salaryMonth->employee, $salaryMonth->month->format('Y-m')
        )], 201);
    }
}
