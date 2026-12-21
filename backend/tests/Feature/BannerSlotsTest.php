<?php

namespace Tests\Feature;

use App\Models\Banner;
use App\Models\User;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class BannerSlotsTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    // Smallest valid GIF with two frames (animation must survive the upload).
    private function animatedGif(): UploadedFile
    {
        $frame = "\x21\xF9\x04\x00\x0A\x00\x00\x00\x2C\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02\x44\x01\x00";
        $bytes = "GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xFF\xFF\xFF"
            ."\x21\xFF\x0BNETSCAPE2.0\x03\x01\x00\x00\x00"
            .$frame.$frame."\x3B";

        return UploadedFile::fake()->createWithContent('anim.gif', $bytes);
    }

    public function test_an_admin_can_create_a_banner_in_every_new_homepage_slot(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        foreach (['homepage_mobile', 'home_strip', 'home_promo', 'home_promo_side', 'home_wide', 'home_deal', 'promo_banner'] as $location) {
            $this->actingAs($admin, 'sanctum')
                ->post('/api/v1/banners', [
                    'title' => "Bannière {$location}",
                    'image' => UploadedFile::fake()->image('b.png', 1200, 400),
                    'link_type' => 'internal',
                    'link_url' => '/boutique',
                    'location' => $location,
                ], ['Accept' => 'application/json'])
                ->assertSuccessful()
                ->assertJsonPath('data.location', $location)
                // No dates: shown with no time limit.
                ->assertJsonPath('data.ends_at', null);
        }

        // The import migration already filled the slot; ours comes last.
        $deals = $this->getJson('/api/v1/banners?location=home_deal')->assertOk()->json('data');
        $this->assertSame('Bannière home_deal', end($deals)['title']);
        $this->assertSame('/boutique', end($deals)['link_url']);
    }

    public function test_link_types_are_validated(): void
    {
        $admin = $this->admin();
        $banner = Banner::create([
            'title' => 'Test', 'image' => '/x.png', 'link_type' => 'none',
            'location' => 'home_strip', 'position' => 1, 'is_active' => true,
        ]);

        // An internal link must be a path of the site.
        $this->actingAs($admin, 'sanctum')
            ->putJson("/api/v1/banners/{$banner->id}", ['link_type' => 'internal', 'link_url' => 'https://evil.example'])
            ->assertJsonValidationErrors('link_url');

        $this->putJson("/api/v1/banners/{$banner->id}", ['link_type' => 'internal', 'link_url' => '#nouveautes'])
            ->assertOk()
            ->assertJsonPath('data.link_url', '#nouveautes');

        // Switching to "no link" clears the stale URL.
        $this->putJson("/api/v1/banners/{$banner->id}", ['link_type' => 'none', 'link_url' => ''])
            ->assertOk()
            ->assertJsonPath('data.link_type', 'none')
            ->assertJsonPath('data.link_url', null);

        $this->putJson("/api/v1/banners/{$banner->id}", ['link_type' => 'sideways'])
            ->assertJsonValidationErrors('link_type');
    }

    public function test_gifs_are_stored_as_uploaded_to_keep_the_animation(): void
    {
        Storage::fake('public');
        $gif = $this->animatedGif();
        $original = $gif->getContent();

        $response = $this->actingAs($this->admin(), 'sanctum')
            ->post('/api/v1/banners', [
                'title' => 'Montres connectées',
                'image' => $gif,
                'link_type' => 'none',
                'location' => 'home_promo_side',
            ], ['Accept' => 'application/json'])
            ->assertSuccessful();

        $path = 'banners/'.basename($response->json('data.image'));
        $this->assertStringEndsWith('.gif', $path);
        Storage::disk('public')->assertExists($path);
        $this->assertSame($original, Storage::disk('public')->get($path));
    }

    public function test_a_mobile_image_can_be_added_and_removed(): void
    {
        Storage::fake('public');
        $admin = $this->admin();

        $id = $this->actingAs($admin, 'sanctum')
            ->post('/api/v1/banners', [
                'title' => 'Large',
                'image' => UploadedFile::fake()->image('wide.png', 1600, 220),
                'mobile_image' => UploadedFile::fake()->image('wide-m.png', 800, 300),
                'link_type' => 'none',
                'location' => 'home_wide',
            ], ['Accept' => 'application/json'])
            ->assertSuccessful()
            ->json('data.id');

        $mobile = Banner::find($id)->mobile_image;
        $this->assertNotNull($mobile);
        Storage::disk('public')->assertExists('banners/'.basename($mobile));

        $this->putJson("/api/v1/banners/{$id}", ['remove_mobile_image' => true])
            ->assertOk()
            ->assertJsonPath('data.mobile_image', null);
        Storage::disk('public')->assertMissing('banners/'.basename($mobile));
    }

    public function test_replacing_or_deleting_an_imported_banner_never_deletes_the_shared_file(): void
    {
        Storage::fake('public');
        Storage::disk('public')->put('static/home/strip-1.png', 'shared');
        $shared = Storage::disk('public')->url('static/home/strip-1.png');

        $banner = Banner::create([
            'title' => 'Méga offres', 'image' => $shared, 'link_type' => 'none',
            'location' => 'home_strip', 'position' => 1, 'is_active' => true,
        ]);

        $this->actingAs($this->admin(), 'sanctum')
            ->post("/api/v1/banners/{$banner->id}", [
                '_method' => 'PUT',
                'image' => UploadedFile::fake()->image('new.png', 600, 220),
            ], ['Accept' => 'application/json'])
            ->assertOk();

        Storage::disk('public')->assertExists('static/home/strip-1.png');
        $this->assertStringContainsString('/banners/', $banner->fresh()->image);

        $banner->update(['image' => $shared]);
        $this->deleteJson("/api/v1/banners/{$banner->id}")->assertNoContent();
        Storage::disk('public')->assertExists('static/home/strip-1.png');
    }

    public function test_the_import_migration_creates_the_former_hardcoded_banners_once(): void
    {
        $migration = require database_path('migrations/2026_12_21_120100_import_static_banners.php');

        Banner::query()->delete();
        Banner::create([
            'title' => 'Déjà là', 'image' => '/x.png', 'link_type' => 'none',
            'location' => 'home_deal', 'position' => 1, 'is_active' => true,
        ]);

        $migration->up();

        $this->assertSame(6, Banner::where('location', 'homepage_mobile')->count());
        $this->assertSame(3, Banner::where('location', 'home_strip')->count());
        $this->assertSame(5, Banner::where('location', 'home_promo')->count());
        $this->assertSame(1, Banner::where('location', 'home_promo_side')->count());
        $this->assertSame(1, Banner::where('location', 'promo_banner')->count());
        // A slot that already had a banner is left alone.
        $this->assertSame(['Déjà là'], Banner::where('location', 'home_deal')->pluck('title')->all());

        $wide = Banner::where('location', 'home_wide')->sole();
        $this->assertStringEndsWith('/images/home/wide-1.png', $wide->image);
        $this->assertStringEndsWith('/images/home/wide-1-mobile.svg', $wide->mobile_image);
        $this->assertSame('/comment-acheter', $wide->link_url);

        $strip = Banner::where('location', 'home_strip')->orderBy('position')->first();
        $this->assertStringEndsWith('/static/home/strip-1.png', $strip->image);
        $this->assertSame('#mega-offres', $strip->link_url);
        $this->assertNull($strip->ends_at);

        // All of them are live on the public endpoint.
        $this->getJson('/api/v1/banners?location=home_promo')->assertJsonCount(5, 'data');
    }
}
