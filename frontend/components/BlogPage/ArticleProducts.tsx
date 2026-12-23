"use client";

import ProductCard from "@/components/ProductCard/ProductCard";
import type { Product } from "@/lib/types";
import styles from "./BlogPage.module.css";

// The article's recommended products. A client component because
// ProductCard is one (add to cart, favourites) without its own directive.
export default function ArticleProducts({ products }: { products: Product[] }) {
  return (
    <div className={styles.productGrid}>
      {products.map((product) => (
        <ProductCard key={product.id} product={product} layout="market" />
      ))}
    </div>
  );
}
