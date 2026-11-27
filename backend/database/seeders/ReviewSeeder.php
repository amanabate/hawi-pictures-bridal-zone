<?php

namespace Database\Seeders;

use App\Models\Review;
use Illuminate\Database\Seeder;

class ReviewSeeder extends Seeder
{
    use SeedData;

    public function run(): void
    {
        foreach ($this->seedData('reviews') as $index => $review) {
            Review::firstOrCreate(['id' => $review['id']], [
                'customer_name' => $review['customer_name'],
                'rating' => $review['rating'],
                'text' => $review['text'],
                'status' => $review['status'],
                // The original store dated these 5 and 12 days before startup.
                'created_at' => now()->subDays([5, 12][$index] ?? 30),
            ]);
        }
    }
}
