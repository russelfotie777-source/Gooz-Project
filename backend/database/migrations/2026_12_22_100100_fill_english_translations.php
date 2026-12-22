<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * English texts for the existing catalogue (by slug), translated from the
     * French texts in production on 2026-12-22: names, descriptions, SEO
     * meta descriptions, specifications and details of the 340 products, and
     * the names of the 40 categories (database/data/*.json).
     *
     * Only fills empty fields: an English text an admin already wrote is
     * never replaced, and slugs missing here (or renamed since) are simply
     * skipped. Editable afterwards in the admin ("Version anglaise").
     */
    public function up(): void
    {
        foreach ($this->load('category_names_en.json') as $slug => $name) {
            DB::table('categories')->where('slug', $slug)->whereNull('name_en')->update(['name_en' => $name]);
        }

        foreach ($this->load('product_translations_en.json') as $slug => $fields) {
            foreach ($fields as $column => $value) {
                if ($value === null || $value === '' || $value === []) {
                    continue;
                }

                DB::table('products')
                    ->where('slug', $slug)
                    ->whereNull($column)
                    ->update([$column => is_array($value) ? json_encode($value, JSON_UNESCAPED_UNICODE) : $value]);
            }
        }

        Cache::forget('public:categories:v4');
    }

    public function down(): void
    {
        // Data only: can't tell these texts apart from ones edited since.
    }

    /**
     * @return array<string, mixed>
     */
    private function load(string $file): array
    {
        return json_decode(
            file_get_contents(database_path('data/'.$file)),
            true,
            flags: JSON_THROW_ON_ERROR,
        );
    }
};
