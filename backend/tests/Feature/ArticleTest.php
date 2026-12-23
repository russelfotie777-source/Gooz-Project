<?php

namespace Tests\Feature;

use App\Jobs\RevalidateFrontendCache;
use App\Models\Article;
use App\Models\Product;
use App\Models\RolePermission;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class ArticleTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    // ---- Storefront -------------------------------------------------------

    public function test_listing_shows_published_articles_only_newest_first(): void
    {
        $older = Article::factory()->create(['published_at' => now()->subDays(5)]);
        $newer = Article::factory()->create(['published_at' => now()->subDay()]);
        Article::factory()->draft()->create();
        Article::factory()->scheduled()->create();

        $response = $this->getJson('/api/v1/articles')->assertOk();

        $this->assertSame([$newer->id, $older->id], collect($response->json('data'))->pluck('id')->all());
        $this->assertArrayNotHasKey('content', $response->json('data.0'));
    }

    public function test_listing_filters_by_type(): void
    {
        $guide = Article::factory()->create(['type' => 'guide']);
        Article::factory()->create(['type' => 'conseil']);

        $ids = collect($this->getJson('/api/v1/articles?type=guide')->assertOk()->json('data'))->pluck('id');

        $this->assertSame([$guide->id], $ids->all());
    }

    public function test_article_page_by_slug_with_faq_and_visible_products_in_order(): void
    {
        $article = Article::factory()->create([
            'slug' => 'choisir-son-routeur',
            'faq' => [['question' => 'WiFi 6 ?', 'answer' => 'Oui.']],
            'title_en' => 'Choosing a router',
            'content_en' => 'Body',
        ]);
        $second = Product::factory()->withActiveVariant()->create();
        $first = Product::factory()->withActiveVariant()->create();
        $hidden = Product::factory()->inactive()->create();
        $article->products()->attach([
            $second->id => ['position' => 1],
            $first->id => ['position' => 0],
            $hidden->id => ['position' => 2],
        ]);

        $response = $this->getJson('/api/v1/articles/choisir-son-routeur')->assertOk();

        $response->assertJsonPath('data.faq.0.question', 'WiFi 6 ?')
            ->assertJsonPath('data.is_translated', true);
        $this->assertSame([$first->id, $second->id], collect($response->json('data.products'))->pluck('id')->all());
    }

    public function test_drafts_and_scheduled_articles_are_not_reachable(): void
    {
        $draft = Article::factory()->draft()->create();
        $scheduled = Article::factory()->scheduled()->create();

        $this->getJson("/api/v1/articles/{$draft->slug}")->assertNotFound();
        $this->getJson("/api/v1/articles/{$scheduled->slug}")->assertNotFound();
    }

    // ---- Admin ------------------------------------------------------------

    public function test_admin_creates_an_article_from_the_multipart_form(): void
    {
        Queue::fake();
        Storage::fake(config('filesystems.media_disk'));
        $products = Product::factory()->withActiveVariant()->count(2)->create();

        $response = $this->actingAs($this->admin(), 'sanctum')->post('/api/v1/admin/articles', [
            'type' => 'guide',
            'title' => 'Bien choisir sa caméra de surveillance',
            'content' => "## Résolution\n\nPrenez au moins 4 MP.",
            'faq' => json_encode([
                ['question' => 'Faut-il internet ?', 'answer' => 'Non, pas pour enregistrer.'],
                ['question' => '', 'answer' => ''],
            ]),
            'product_ids' => json_encode([$products[1]->id, $products[0]->id]),
            'is_published' => '1',
            'cover_image' => UploadedFile::fake()->image('cover.jpg', 1200, 630),
        ], ['Accept' => 'application/json']);

        $response->assertCreated()
            ->assertJsonPath('data.slug', 'bien-choisir-sa-camera-de-surveillance')
            ->assertJsonPath('data.is_published', true)
            ->assertJsonCount(1, 'data.faq')
            ->assertJsonPath('data.products.0.id', $products[1]->id);
        $this->assertNotNull($response->json('data.published_at'));
        $this->assertNotNull($response->json('data.cover_image'));
        Queue::assertPushed(RevalidateFrontendCache::class);
    }

    public function test_editing_keeps_the_publication_date_and_can_clear_the_products(): void
    {
        Queue::fake();
        $publishedAt = now()->subMonth()->startOfSecond();
        $article = Article::factory()->create(['published_at' => $publishedAt]);
        $article->products()->attach(Product::factory()->withActiveVariant()->create()->id);

        $this->actingAs($this->admin(), 'sanctum')->post("/api/v1/admin/articles/{$article->id}", [
            '_method' => 'PUT',
            'title' => 'Nouveau titre',
            'product_ids' => '[]',
        ], ['Accept' => 'application/json'])->assertOk();

        $article->refresh();
        $this->assertSame('Nouveau titre', $article->title);
        $this->assertTrue($article->published_at->equalTo($publishedAt));
        $this->assertCount(0, $article->products);
    }

    public function test_admin_sees_drafts_and_can_delete(): void
    {
        Queue::fake();
        $draft = Article::factory()->draft()->create();

        $published = Article::factory()->create();

        // The starter articles (a migration) are drafts too.
        $drafts = collect($this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/articles?status=draft')->assertOk()->json('data'));
        $this->assertTrue($drafts->pluck('id')->contains($draft->id));
        $this->assertFalse($drafts->pluck('id')->contains($published->id));
        $this->assertTrue($drafts->every(fn ($article) => $article['is_published'] === false));

        $this->deleteJson("/api/v1/admin/articles/{$draft->id}")->assertNoContent();
        $this->assertModelMissing($draft);
    }

    public function test_slug_must_be_unique_and_url_safe(): void
    {
        Article::factory()->create(['slug' => 'deja-pris']);
        $admin = $this->admin();

        $this->actingAs($admin, 'sanctum')->postJson('/api/v1/admin/articles', [
            'type' => 'conseil', 'title' => 'X', 'slug' => 'deja-pris', 'content' => 'Texte',
        ])->assertUnprocessable()->assertJsonValidationErrors('slug');

        $this->postJson('/api/v1/admin/articles', [
            'type' => 'conseil', 'title' => 'X', 'slug' => 'Pas Bon!', 'content' => 'Texte',
        ])->assertUnprocessable()->assertJsonValidationErrors('slug');
    }

    public function test_editor_uploads_an_image_for_the_article_text(): void
    {
        Storage::fake(config('filesystems.media_disk'));

        $response = $this->actingAs($this->admin(), 'sanctum')->post('/api/v1/admin/articles/images', [
            'image' => UploadedFile::fake()->image('photo.jpg', 2400, 1600),
        ], ['Accept' => 'application/json']);

        $response->assertCreated();
        $this->assertStringContainsString('articles/content/', $response->json('data.url'));
    }

    public function test_staff_needs_the_manage_articles_permission(): void
    {
        $staff = User::factory()->create(['role' => 'staff']);
        $this->actingAs($staff, 'sanctum')->getJson('/api/v1/admin/articles')->assertForbidden();

        RolePermission::create(['role' => 'staff', 'permission' => 'manage-articles']);
        $this->getJson('/api/v1/admin/articles')->assertOk();

        $customer = User::factory()->create(['role' => 'customer']);
        $this->actingAs($customer, 'sanctum')->getJson('/api/v1/admin/articles')->assertForbidden();
    }
}
