<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\ProductVariant;
use App\Models\Stock;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class StatsController extends Controller
{
    private const CANCELLED_STATUS = 'annulée';

    private const PENDING_STATUS = 'en_attente';

    private const LOW_STOCK_THRESHOLD = 5;

    private const LOW_STOCK_LIMIT = 10;

    public function overview(Request $request)
    {
        $paidOrders = Order::query()->where('status', '!=', self::CANCELLED_STATUS);

        $canSeeRevenue = (bool) $request->user()?->hasPermission('view-stats');
        $totalRevenue = (clone $paidOrders)->sum('total_amount');
        $totalOrders = (clone $paidOrders)->count();

        $ordersByStatus = Order::query()
            ->select('status', DB::raw('count(*) as count'))
            ->groupBy('status')
            ->pluck('count', 'status');

        $lowStock = $this->lowStockVariants();

        return response()->json([
            // Money figures only for full statistics access — a dashboard-only
            // role (gestionnaire) sees order counts and stock, not revenue.
            'total_revenue' => $canSeeRevenue ? round((float) $totalRevenue, 2) : null,
            'total_orders' => $totalOrders,
            'average_order_value' => $canSeeRevenue ? ($totalOrders > 0 ? round($totalRevenue / $totalOrders, 2) : 0) : null,
            'orders_by_status' => $ordersByStatus,
            'pending_orders' => (clone $paidOrders)->where('status', self::PENDING_STATUS)->count(),
            'orders_today' => Order::query()->whereDate('created_at', now()->toDateString())->count(),
            'total_customers' => User::query()->where('role', 'customer')->count(),
            'low_stock' => $lowStock->take(self::LOW_STOCK_LIMIT)->values(),
            'low_stock_total' => $lowStock->count(),
            'out_of_stock_total' => $lowStock->where('quantity_available', '<=', 0)->count(),
        ]);
    }

    /**
     * Every sellable variant (active, of an active product) whose stock —
     * summed over all warehouses, as the storefront counts it — is at or
     * under the threshold, emptiest first. Starts from the variants, not the
     * stock rows, so a variant that has no stock row at all (never stocked)
     * shows up as out of stock instead of being silently left out.
     */
    /**
     * Every low-stock / out-of-stock variant, paginated — the full list
     * behind the dashboard's top 10, never-stocked variants included (the
     * Stocks page only knows variants that already have a stock row).
     */
    public function lowStock(Request $request)
    {
        $perPage = min(max((int) $request->query('per_page', 25), 1), 100);
        $search = trim((string) $request->query('q', ''));

        $all = $this->lowStockVariants($search !== '' ? $search : null);
        $lastPage = max(1, (int) ceil($all->count() / $perPage));
        $page = min(max((int) $request->query('page', 1), 1), $lastPage);

        return response()->json([
            'data' => $all->forPage($page, $perPage)->values(),
            'meta' => [
                'current_page' => $page,
                'last_page' => $lastPage,
                'per_page' => $perPage,
                'total' => $all->count(),
            ],
            'out_of_stock_total' => $all->where('quantity_available', '<=', 0)->count(),
            'threshold' => self::LOW_STOCK_THRESHOLD,
        ]);
    }

    private function lowStockVariants(?string $search = null)
    {
        $available = 'COALESCE(SUM(stocks.quantity_available - stocks.quantity_reserved), 0)';

        $rows = ProductVariant::query()
            ->join('products', 'products.id', '=', 'product_variants.product_id')
            ->leftJoin('stocks', 'stocks.product_variant_id', '=', 'product_variants.id')
            ->where('products.is_active', true)
            ->where('product_variants.is_active', true)
            ->when($search, fn ($query) => $query->where(function ($query) use ($search) {
                $like = '%'.addcslashes($search, '%_\\').'%';
                $query->where('products.name', 'like', $like)
                    ->orWhere('product_variants.name', 'like', $like)
                    ->orWhere('product_variants.barcode', 'like', $like);
            }))
            ->groupBy(
                'product_variants.id',
                'product_variants.name',
                'product_variants.size',
                'product_variants.color',
                'product_variants.material',
                'product_variants.product_id',
                'products.name'
            )
            ->havingRaw("{$available} <= ?", [self::LOW_STOCK_THRESHOLD])
            ->orderByRaw("{$available} asc")
            ->orderBy('products.name')
            ->get([
                'product_variants.id',
                'product_variants.product_id',
                'product_variants.name as variant_name',
                'product_variants.size',
                'product_variants.color',
                'product_variants.material',
                'products.name as product_name',
                DB::raw("{$available} as available"),
            ]);

        // Variant name shown only for products sold in several variants.
        $variantCounts = ProductVariant::query()
            ->whereIn('product_id', $rows->pluck('product_id')->unique())
            ->where('is_active', true)
            ->selectRaw('product_id, count(*) as total')
            ->groupBy('product_id')
            ->pluck('total', 'product_id');

        $warehouses = Stock::query()
            ->whereIn('product_variant_id', $rows->pluck('id'))
            ->with('warehouse:id,name')
            ->get()
            ->groupBy('product_variant_id');

        return $rows->map(function ($row) use ($variantCounts, $warehouses) {
            // Same label as ProductVariantResource's display_name.
            $variantLabel = $row->variant_name
                ?: collect([$row->size, $row->color, $row->material])->filter()->join(' · ')
                ?: null;

            return [
                'product_id' => (int) $row->product_id,
                'variant_id' => (int) $row->id,
                'variant_name' => $variantLabel,
                'product_name' => ($variantCounts[$row->product_id] ?? 1) > 1 && $variantLabel
                    ? "{$row->product_name} — {$variantLabel}"
                    : $row->product_name,
                'warehouse_name' => ($warehouses[$row->id] ?? collect())
                    ->pluck('warehouse.name')->filter()->unique()->implode(', ') ?: null,
                'quantity_available' => (int) $row->available,
            ];
        });
    }

    public function revenue(Request $request)
    {
        $from = $request->query('from')
            ? Carbon::parse($request->query('from'))->startOfDay()
            : now()->subDays(29)->startOfDay();

        $to = $request->query('to')
            ? Carbon::parse($request->query('to'))->endOfDay()
            : now()->endOfDay();

        $rows = Order::query()
            ->where('status', '!=', self::CANCELLED_STATUS)
            ->whereBetween('created_at', [$from, $to])
            ->select(
                DB::raw('DATE(created_at) as date'),
                DB::raw('SUM(total_amount) as revenue'),
                DB::raw('COUNT(*) as orders_count')
            )
            ->groupBy('date')
            ->orderBy('date')
            ->get();

        return response()->json(['data' => $rows]);
    }

    public function topProducts(Request $request)
    {
        $limit = min((int) $request->query('limit', 10), 50) ?: 10;

        $rows = OrderItem::query()
            ->join('orders', 'orders.id', '=', 'order_items.order_id')
            ->join('products', 'products.id', '=', 'order_items.product_id')
            ->where('orders.status', '!=', self::CANCELLED_STATUS)
            ->select(
                'products.id as product_id',
                'products.name as product_name',
                DB::raw('SUM(order_items.quantity) as quantity_sold'),
                DB::raw('SUM(order_items.quantity * order_items.unit_price) as revenue')
            )
            ->groupBy('products.id', 'products.name')
            ->orderByDesc('quantity_sold')
            ->limit($limit)
            ->get();

        return response()->json(['data' => $rows]);
    }
}
