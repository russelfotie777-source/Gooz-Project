"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { apiFetch, ApiError, Paginated } from "@/lib/api";
import { useGoBack } from "@/lib/useGoBack";
import { ProductForm, ProductOption, ProductSpecificationValue } from "@/components/product-form";

type Product = {
  id: number;
  name: string;
  description: string | null;
  meta_description: string | null;
  specifications: ProductSpecificationValue[];
  product_details: string | null;
  more_info: string | null;
  name_en: string | null;
  description_en: string | null;
  meta_description_en: string | null;
  specifications_en: ProductSpecificationValue[];
  product_details_en: string | null;
  more_info_en: string | null;
  reference: string | null;
  is_active: boolean;
  categories: { id: number }[];
  brand: { id: number } | null;
};

export default function EditProductPage() {
  const params = useParams<{ id: string }>();
  const productId = Number(params.id);
  const goBack = useGoBack("/dashboard/produits");

  const [product, setProduct] = useState<Product | null>(null);
  const [categories, setCategories] = useState<ProductOption[]>([]);
  const [brands, setBrands] = useState<ProductOption[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ data: Product }>(`/admin/products/${productId}`)
      .then((res) => setProduct(res.data))
      .catch(() => setError("Impossible de charger ce produit."));
    apiFetch<Paginated<ProductOption>>("/admin/categories?per_page=100")
      .then((res) => setCategories(res.data))
      .catch(() => {});
    apiFetch<{ data: ProductOption[] }>("/brands")
      .then((res) => setBrands(res.data))
      .catch(() => {});
  }, [productId]);

  async function handleSubmit(payload: Record<string, unknown>) {
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch(`/products/${productId}`, { method: "PUT", body: JSON.stringify(payload) });
      goBack();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Échec de la mise à jour.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="text-white">
      <div className="mb-4 flex items-center gap-1.5 text-xs text-white/40">
        <Link href="/dashboard/produits" className="hover:text-white/70">
          Produits
        </Link>
        <ChevronRight className="h-3 w-3" />
        <span>Modifier</span>
      </div>

      <h1 className="mb-6 text-2xl font-bold">Modifier Produit</h1>

      {product && (
        <ProductForm
          categories={categories}
          brands={brands}
          initial={{
            name: product.name,
            category_ids: product.categories.map((c) => String(c.id)),
            brand_id: product.brand ? String(product.brand.id) : "",
            reference: product.reference ?? "",
            is_active: product.is_active,
            description: product.description ?? "",
            meta_description: product.meta_description ?? "",
            specifications: product.specifications,
            product_details: product.product_details ?? "",
            more_info: product.more_info ?? "",
            name_en: product.name_en ?? "",
            description_en: product.description_en ?? "",
            meta_description_en: product.meta_description_en ?? "",
            specifications_en: product.specifications_en ?? [],
            product_details_en: product.product_details_en ?? "",
            more_info_en: product.more_info_en ?? "",
          }}
          submitting={submitting}
          error={error}
          submitLabel="Enregistrer"
          onCancel={goBack}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
