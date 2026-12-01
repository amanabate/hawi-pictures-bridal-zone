<?php

use App\Http\Controllers\Api\Admin;
use App\Http\Controllers\Api\CronController;
use App\Http\Controllers\Api\FileController;
use App\Http\Controllers\Api\PublicApi;
use App\Http\Controllers\Api\ServerDateController;
use Illuminate\Support\Facades\Route;

/*
| Response envelope for every endpoint:
|   success: {success: true, data, meta?}
|   failure: {success: false, error: {code, messageKey?, message}}
*/

Route::get('server-date', ServerDateController::class);

// ---------------------------------------------------------------- Public site
Route::prefix('public')->group(function () {
    Route::get('packages', [PublicApi\CatalogController::class, 'packages']);
    Route::get('services', [PublicApi\CatalogController::class, 'services']);
    Route::get('gallery', [PublicApi\CatalogController::class, 'gallery']);
    Route::get('settings/public', [PublicApi\CatalogController::class, 'settings']);
    Route::get('availability', PublicApi\AvailabilityController::class)->middleware('throttle:60,1');
    Route::get('reviews', [PublicApi\ReviewController::class, 'index']);
    Route::get('bookings/check', [PublicApi\BookingController::class, 'check'])->middleware('throttle:public-lookup');

    Route::post('bookings', [PublicApi\BookingController::class, 'store'])->middleware('throttle:bookings');

    // Employee invitation links (single use, expiring)
    Route::get('invitations/{token}', [PublicApi\InvitationController::class, 'show'])->middleware('throttle:public-lookup')->where('token', '[A-Za-z0-9]{20,100}');
    Route::post('invitations/{token}/accept', [PublicApi\InvitationController::class, 'accept'])->middleware('throttle:public-forms')->where('token', '[A-Za-z0-9]{20,100}');
    Route::post('reviews', [PublicApi\ReviewController::class, 'store'])->middleware('throttle:public-forms');
});

// ----------------------------------------------------------------- Admin area
Route::prefix('admin')->group(function () {
    Route::post('login', [Admin\AuthController::class, 'login'])->middleware('throttle:admin-login');
    Route::post('auth', [Admin\AuthController::class, 'pin'])->middleware('throttle:admin-login');

    // Booking policies are read by the public booking form; only the owner may change them.
    Route::get('settings', [Admin\SettingsController::class, 'show']);

    Route::middleware('auth:sanctum')->group(function () {
        Route::post('logout', [Admin\AuthController::class, 'logout']);
        Route::get('me', [Admin\AuthController::class, 'me']);
        Route::post('profile/change-password', [Admin\ProfileController::class, 'changePassword']);

        // Every active login: own portal (dashboard, assigned work, read-only salary) and notifications.
        // None of these take another person's id, so nobody reaches someone else's work or salary.
        Route::middleware('role:owner,receptionist,staff,stock_manager')->group(function () {
            Route::get('me/dashboard', [Admin\MeController::class, 'dashboard']);
            Route::get('me/salary', [Admin\MeController::class, 'salary']);
            Route::get('me/assignments', [Admin\MeController::class, 'assignments']);
            Route::patch('me/assignments/{assignment}', [Admin\MeController::class, 'updateAssignment'])->whereNumber('assignment');

            Route::get('notifications', [Admin\NotificationController::class, 'index']);
            Route::get('notifications/unread-count', [Admin\NotificationController::class, 'unreadCount']);
            Route::post('notifications/read-all', [Admin\NotificationController::class, 'readAll']);
            Route::post('notifications/{id}/read', [Admin\NotificationController::class, 'read'])->whereUuid('id');

            // Phone / desktop alerts (this device's push subscription): every login, for its own notifications.
            Route::get('push/key', [Admin\PushSubscriptionController::class, 'key']);
            Route::post('push/subscriptions', [Admin\PushSubscriptionController::class, 'store']);
            Route::delete('push/subscriptions', [Admin\PushSubscriptionController::class, 'destroy']);
            Route::post('push/test', [Admin\PushSubscriptionController::class, 'test'])->middleware('throttle:public-forms');

            // Employees report stock they used (waits for the owner's approval) and see their own reports.
            Route::get('me/stock/products', [Admin\StockTransactionController::class, 'myProducts']);
            Route::get('me/stock/reasons', [Admin\StockTransactionController::class, 'myReasons']);
            Route::get('me/stock/usages', [Admin\StockTransactionController::class, 'myUsages']);
            Route::post('me/stock/usages', [Admin\StockTransactionController::class, 'reportUsage']);
        });

        // Front desk (owner and receptionist): customers, bookings, calendar, customer payments, assignments.
        Route::middleware('role:owner,receptionist')->group(function () {
            Route::get('bookings', [Admin\BookingController::class, 'index']);
            Route::post('bookings', [Admin\BookingController::class, 'store']);
            Route::post('bookings/expire', [Admin\BookingController::class, 'expire']);
            Route::patch('bookings/{booking}', [Admin\BookingController::class, 'update']);
            Route::get('bookings/{booking}/screenshot', [Admin\BookingController::class, 'screenshot']);

            Route::get('customers', [Admin\CustomerController::class, 'index']);
            Route::post('customers', [Admin\CustomerController::class, 'store']);
            Route::get('customers/{customer}', [Admin\CustomerController::class, 'show'])->whereNumber('customer');
            Route::patch('customers/{customer}', [Admin\CustomerController::class, 'update'])->whereNumber('customer');

            Route::get('assignments', [Admin\AssignmentController::class, 'index']);
            Route::get('staff-permissions', [Admin\StaffPermissionController::class, 'show']);

            // Packages are read for the booking form; changing them is owner only (below).
            Route::get('packages', [Admin\PackageController::class, 'index']);

            // Booking days: daily limit (owner only, checked inside) and closed days.
            Route::get('schedule', [Admin\ScheduleController::class, 'show']);
            Route::put('schedule/limit', [Admin\ScheduleController::class, 'updateLimit']);
            Route::post('schedule/closed-dates', [Admin\ScheduleController::class, 'close']);
            Route::delete('schedule/closed-dates/{date}', [Admin\ScheduleController::class, 'reopen'])->where('date', '\d{4}-\d{2}-\d{2}');
            Route::put('schedule/day-limits/{date}', [Admin\ScheduleController::class, 'setDayLimit'])->where('date', '\d{4}-\d{2}-\d{2}');
            Route::delete('schedule/day-limits/{date}', [Admin\ScheduleController::class, 'clearDayLimit'])->where('date', '\d{4}-\d{2}-\d{2}');


            Route::get('employees/directory', [Admin\EmployeeController::class, 'directory']);
            // Customer payments (status, price, deposit, balance, history). Business reports are owner only.
            Route::get('finance/payments', Admin\PaymentLedgerController::class);
        });

        // Stock Management: the owner and stock managers (never bookings, customers, payments, Finance or payroll).
        Route::middleware('role:owner,stock_manager')->group(function () {
                Route::prefix('stock')->group(function () {
                    Route::get('overview', [Admin\StockController::class, 'overview']);
                    Route::get('meta', [Admin\StockController::class, 'meta']);
                    Route::get('bookings', [Admin\StockController::class, 'bookings']);
                Route::get('customers', [Admin\StockController::class, 'customers']);
                Route::get('customers/{customer}/usage', [Admin\StockController::class, 'customerUsage'])->whereNumber('customer');
                Route::post('usage-reasons', [Admin\StockController::class, 'storeReason']);
                Route::patch('usage-reasons/{reason}', [Admin\StockController::class, 'updateReason'])->whereNumber('reason');
                    Route::get('categories', [Admin\StockController::class, 'categories']);
                    Route::post('categories', [Admin\StockController::class, 'storeCategory']);
                    Route::patch('categories/{category}', [Admin\StockController::class, 'updateCategory'])->whereNumber('category');
                    Route::post('units', [Admin\StockController::class, 'storeUnit']);
                    Route::patch('units/{unit}', [Admin\StockController::class, 'updateUnit'])->whereNumber('unit');
                    Route::get('products', [Admin\StockController::class, 'products']);
                    Route::post('products', [Admin\StockController::class, 'storeProduct']);
                    Route::get('products/{product}', [Admin\StockController::class, 'showProduct'])->whereNumber('product');
                    Route::patch('products/{product}', [Admin\StockController::class, 'updateProduct'])->whereNumber('product');
                    Route::post('products/{product}/adjust', [Admin\StockController::class, 'adjust'])->whereNumber('product');
                    Route::get('movements', [Admin\StockController::class, 'movements']);
                    Route::post('movements/{movement}/reverse', [Admin\StockController::class, 'reverse'])->whereNumber('movement');
                    Route::get('reports', [Admin\StockController::class, 'report']);
                    Route::get('purchases', [Admin\StockTransactionController::class, 'purchases']);
                    Route::post('purchases', [Admin\StockTransactionController::class, 'storePurchase']);
                    Route::get('purchases/{purchase}', [Admin\StockTransactionController::class, 'showPurchase'])->whereNumber('purchase');
                    Route::get('usages', [Admin\StockTransactionController::class, 'usages']);
                    Route::post('usages', [Admin\StockTransactionController::class, 'storeUsage']);
                    Route::post('usages/{usage}/approve', [Admin\StockTransactionController::class, 'approveUsage'])->whereNumber('usage');
                    Route::post('usages/{usage}/reject', [Admin\StockTransactionController::class, 'rejectUsage'])->whereNumber('usage');
                });
        });

        Route::middleware('role:owner')->group(function () {
            // Business finance and reports, the audit trail, packages and gallery
            Route::get('finance', Admin\FinanceController::class);
            Route::get('reports', Admin\ReportController::class);
            Route::get('activity-log', Admin\ActivityLogController::class);
            Route::patch('packages', [Admin\PackageController::class, 'bulk']);
            Route::patch('packages/{package}', [Admin\PackageController::class, 'update'])->withTrashed();
            Route::get('gallery', [Admin\GalleryController::class, 'index']);
            Route::post('gallery', [Admin\GalleryController::class, 'store']);
            Route::patch('gallery', [Admin\GalleryController::class, 'bulk']);
            Route::patch('gallery/{galleryItem}', [Admin\GalleryController::class, 'update'])->withTrashed();

            // Announcements, work instructions and schedule reminders to employees
            Route::post('announcements', [Admin\NotificationController::class, 'announce']);
            Route::put('staff-permissions', [Admin\StaffPermissionController::class, 'update']);

            // Stock alert configuration stays with the owner: studio-wide levels and each product's level.
            Route::put('stock/settings', [Admin\StockController::class, 'updateSettings']);
            Route::put('stock/products/{product}/alert-threshold', [Admin\StockController::class, 'setThreshold'])->whereNumber('product');


            // My Employees: employees, invitations and salaries
            Route::get('employees', [Admin\EmployeeController::class, 'index']);
            Route::post('employees', [Admin\EmployeeController::class, 'store']);
            Route::get('employees/stats', [Admin\EmployeeController::class, 'stats']);
            Route::get('employees/{employee}', [Admin\EmployeeController::class, 'show'])->whereNumber('employee');
            Route::patch('employees/{employee}', [Admin\EmployeeController::class, 'update'])->whereNumber('employee');
            Route::post('employees/{employee}/salary', [Admin\EmployeeController::class, 'changeSalary'])->whereNumber('employee');
            Route::get('employees/{employee}/salary-month', [Admin\SalaryController::class, 'employeeMonth'])->whereNumber('employee');
            Route::get('salaries', [Admin\SalaryController::class, 'month']);
            Route::post('salaries/{salaryMonth}/transactions', [Admin\SalaryController::class, 'record'])->whereNumber('salaryMonth');
            Route::get('employee-invitations', [Admin\InvitationController::class, 'index']);
            Route::post('employee-invitations', [Admin\InvitationController::class, 'store']);
            Route::post('employee-invitations/{invitation}/resend', [Admin\InvitationController::class, 'resend'])->whereNumber('invitation');
            Route::post('employee-invitations/{invitation}/revoke', [Admin\InvitationController::class, 'revoke'])->whereNumber('invitation');

            Route::delete('bookings/{booking}', [Admin\BookingController::class, 'destroy']);
            Route::post('bookings/reset-demo', [Admin\BookingController::class, 'resetDemo']);

            Route::post('packages', [Admin\PackageController::class, 'store']);
            Route::delete('packages/{package}', [Admin\PackageController::class, 'destroy'])->withTrashed();

            Route::put('settings', [Admin\SettingsController::class, 'update']);
            Route::put('studio-contact', [Admin\StudioContactController::class, 'update']);
        });
    });
});

// --------------------------------------------------------------- Scheduling
Route::match(['get', 'post'], 'cron/expire-bookings', CronController::class);

// Private payment screenshots, reachable only through short-lived signed URLs.
Route::get('files/screenshots/{payment}', [FileController::class, 'screenshot'])
    ->name('files.screenshot')
    ->middleware('signed:relative');
