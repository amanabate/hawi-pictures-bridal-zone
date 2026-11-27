<?php

use Illuminate\Support\Facades\Route;

// API-only backend; the website is served by the Next.js frontend.
Route::get('/', fn () => response()->json(['name' => config('app.name'), 'api' => url('/api')]));
