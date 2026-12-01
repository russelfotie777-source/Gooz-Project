<?php

namespace Tests\Feature;

use App\Models\Banner;
use App\Models\Product;
use App\Models\User;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class MediaLibraryTest extends TestCase
{
    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    /** Stores a fake file on the media disk and returns its public URL. */
    private function storeFile(string $path, string $contents = 'image-bytes'): string
    {
        Storage::disk('public')->put($path, $contents);

        return Storage::disk('public')->url($path);
    }

    public function test_a_guest_cannot_open_the_gallery(): void
    {
        $this->getJson('/api/v1/admin/media')->assertUnauthorized();
    }

    public function test_a_staff_member_without_the_permission_is_forbidden(): void
    {
        $staff = User::factory()->create(['role' => 'staff']);

        $this->actingAs($staff, 'sanctum')->getJson('/api/v1/admin/media')->assertForbidden();
    }

    public function test_product_images_are_grouped_by_product_with_the_primary_first(): void
    {
        Storage::fake('public');
        $product = Product::factory()->create(['name' => 'Sneakers Classic', 'reference' => 'SNK-001']);
        $product->images()->create([
            'image_url' => $this->storeFile("products/{$product->id}/second.avif"),
            'thumbnail_url' => $this->storeFile("products/{$product->id}/second-thumb.avif"),
            'is_primary' => false,
        ]);
        $product->images()->create([
            'image_url' => $this->storeFile("products/{$product->id}/main.avif"),
            'thumbnail_url' => $this->storeFile("products/{$product->id}/main-thumb.avif"),
            'is_primary' => true,
        ]);
        Product::factory()->create(); // no images: must not show up

        $response = $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/media?type=products');

        $response->assertOk();
        $response->assertJsonCount(1, 'data');
        $response->assertJsonPath('data.0.title', 'Sneakers Classic');
        $response->assertJsonPath('data.0.subtitle', 'Réf. SNK-001');
        $response->assertJsonPath('data.0.images.0.path', "products/{$product->id}/main.avif");
        $response->assertJsonPath('data.0.images.0.label', 'Principale');
        $response->assertJsonPath('data.0.images.1.path', "products/{$product->id}/second.avif");
        $response->assertJsonPath('counts.products', 1);
    }

    public function test_products_can_be_searched_by_name_or_reference(): void
    {
        Storage::fake('public');
        foreach ([['Théière Inox', 'MAI-001'], ['Sac à dos', 'SAC-001']] as [$name, $reference]) {
            $product = Product::factory()->create(['name' => $name, 'reference' => $reference]);
            $product->images()->create(['image_url' => $this->storeFile("products/{$product->id}/a.avif")]);
        }

        $this->actingAs($this->admin(), 'sanctum')
            ->getJson('/api/v1/admin/media?type=products&q=SAC-0')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.title', 'Sac à dos');
    }

    public function test_files_no_longer_referenced_anywhere_are_listed_as_orphans(): void
    {
        Storage::fake('public');
        Banner::create(['title' => 'Promo', 'image' => $this->storeFile('banners/live.avif'), 'location' => 'homepage', 'position' => 1, 'is_active' => true]);
        $this->storeFile('products/999/deleted-product.avif');
        $this->storeFile('banners/replaced.avif');
        $this->storeFile('avatars/customer.avif'); // outside the gallery: never listed
        $this->storeFile('products/999/notes.txt'); // not an image

        $response = $this->actingAs($this->admin(), 'sanctum')->getJson('/api/v1/admin/media?type=orphans');

        $response->assertOk();
        $paths = collect($response->json('data'))->pluck('images.0.path')->all();
        $this->assertEqualsCanonicalizing(['banners/replaced.avif', 'products/999/deleted-product.avif'], $paths);
        $this->assertSame('Produit #999', collect($response->json('data'))->firstWhere('title', 'deleted-product.avif')['subtitle']);
    }

    public function test_an_image_can_be_downloaded_by_its_path(): void
    {
        Storage::fake('public');
        $this->storeFile('banners/promo.avif', 'banner-bytes');

        $response = $this->actingAs($this->admin(), 'sanctum')
            ->get('/api/v1/admin/media/download?path=banners/promo.avif');

        $response->assertOk();
        $this->assertStringContainsString('attachment', $response->headers->get('content-disposition'));
        $this->assertSame('banner-bytes', $response->streamedContent());
    }

    public function test_downloads_are_restricted_to_the_gallery_folders(): void
    {
        Storage::fake('public');
        $this->storeFile('avatars/customer.avif');
        $admin = $this->admin();

        foreach (['avatars/customer.avif', 'banners/../avatars/customer.avif', '/etc/passwd', 'banners'] as $path) {
            $this->actingAs($admin, 'sanctum')
                ->getJson('/api/v1/admin/media/download?path='.urlencode($path))
                ->assertStatus(422);
        }

        $this->actingAs($admin, 'sanctum')
            ->getJson('/api/v1/admin/media/download?path=banners/missing.avif')
            ->assertNotFound();
    }

    public function test_all_photos_of_a_product_can_be_downloaded_as_a_zip(): void
    {
        Storage::fake('public');
        $product = Product::factory()->create(['name' => 'Écouteurs Bluetooth']);
        $product->images()->create(['image_url' => $this->storeFile("products/{$product->id}/a.avif", 'aaa'), 'is_primary' => true]);
        $product->images()->create(['image_url' => $this->storeFile("products/{$product->id}/b.avif", 'bbb')]);

        $response = $this->actingAs($this->admin(), 'sanctum')
            ->get("/api/v1/admin/media/products/{$product->id}/zip");

        $response->assertOk();
        $this->assertStringContainsString('ecouteurs-bluetooth-photos.zip', $response->headers->get('content-disposition'));

        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($response->getFile()->getPathname()));
        $this->assertSame(2, $zip->numFiles);
        $this->assertSame('aaa', $zip->getFromName('01-a.avif'));
        $this->assertSame('bbb', $zip->getFromName('02-b.avif'));
        $zip->close();
    }
}
