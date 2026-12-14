<?php

namespace Tests\Feature;

use App\Models\Category;
use App\Models\User;
use Tests\TestCase;

/**
 * A category's introduction text (category page + meta description), one
 * per site language, set from the admin and served by the public API.
 */
class CategoryDescriptionTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    public function test_admin_sets_both_introductions_and_the_public_listing_serves_them(): void
    {
        $category = Category::factory()->create(['slug' => 'routeurs']);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/categories/{$category->id}", [
                'description' => 'Routeurs WiFi et 4G.',
                'description_en' => 'WiFi and 4G routers.',
            ])
            ->assertOk()
            ->assertJsonPath('data.description', 'Routeurs WiFi et 4G.')
            ->assertJsonPath('data.description_en', 'WiFi and 4G routers.');

        $this->getJson('/api/v1/categories')
            ->assertOk()
            ->assertJsonPath('data.0.description', 'Routeurs WiFi et 4G.')
            ->assertJsonPath('data.0.description_en', 'WiFi and 4G routers.');
    }

    public function test_an_empty_field_clears_the_text_and_an_absent_one_keeps_it(): void
    {
        $category = Category::factory()->create([
            'description' => 'Texte FR',
            'description_en' => 'EN text',
        ]);

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/categories/{$category->id}", ['description_en' => ''])
            ->assertOk()
            ->assertJsonPath('data.description', 'Texte FR')
            ->assertJsonPath('data.description_en', null);
    }

    public function test_a_too_long_introduction_is_rejected(): void
    {
        $category = Category::factory()->create();

        $this->actingAs($this->admin(), 'sanctum')
            ->putJson("/api/v1/categories/{$category->id}", ['description' => str_repeat('a', 5001)])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('description');
    }
}
