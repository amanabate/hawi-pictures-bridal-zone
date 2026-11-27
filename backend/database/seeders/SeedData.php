<?php

namespace Database\Seeders;

/**
 * Reads the JSON exported from the previous TypeScript app (database/seeders/data).
 */
trait SeedData
{
    protected function seedData(string $name): array
    {
        return json_decode(file_get_contents(__DIR__."/data/$name.json"), true, flags: JSON_THROW_ON_ERROR);
    }
}
