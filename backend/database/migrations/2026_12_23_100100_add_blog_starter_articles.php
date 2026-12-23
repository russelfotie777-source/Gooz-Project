<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * Three first articles for the blog (two buying guides and an
     * ordering FAQ, facts taken from the site's own legal pages), as
     * DRAFTS: nothing appears on the storefront until someone reviews and
     * publishes them from admin > Blog. Skips any slug that already exists,
     * so it never overwrites an article edited in the meantime.
     */
    public function up(): void
    {
        $articles = json_decode(file_get_contents(database_path('data/blog_starter_articles.json')), true);
        $now = now();

        foreach ($articles as $article) {
            if (DB::table('articles')->where('slug', $article['slug'])->exists()) {
                continue;
            }

            DB::table('articles')->insert([
                'type' => $article['type'],
                'slug' => $article['slug'],
                'title' => $article['title'],
                'excerpt' => $article['excerpt'],
                'meta_description' => $article['meta_description'],
                'content' => $article['content'],
                'faq' => json_encode($article['faq'], JSON_UNESCAPED_UNICODE),
                'is_published' => false,
                'published_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
        }
    }

    public function down(): void
    {
        // Left in place: they may have been edited and published since.
    }
};
