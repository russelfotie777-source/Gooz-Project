"use client";

import { useRef, useState } from "react";
import {
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Lightbulb,
  Link2,
  List,
  ListOrdered,
  Loader2,
  Minus,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { showToast } from "@/lib/toast";
import { MarkdownPreview } from "@/components/markdown-preview";

/**
 * Text editor for blog articles: a plain textarea writing the storefront's
 * Markdown dialect (lib/markdown.ts), a toolbar so nobody has to know the
 * syntax, and a preview tab showing what the page will look like.
 */
export function MarkdownEditor({
  value,
  onChange,
  rows = 18,
  maxLength = 100000,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const textarea = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [uploading, setUploading] = useState(false);

  // Replaces the selection with `text`, then selects [selectFrom, selectTo)
  // inside it (or puts the cursor at its end).
  function replaceSelection(build: (selected: string) => { text: string; selectFrom?: number; selectTo?: number }) {
    const el = textarea.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const { text, selectFrom, selectTo } = build(value.slice(start, end));
    onChange(value.slice(0, start) + text + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + (selectFrom ?? text.length), start + (selectTo ?? text.length));
    });
  }

  function wrap(marker: string, fallback: string) {
    replaceSelection((selected) => {
      const inner = selected || fallback;
      return { text: `${marker}${inner}${marker}`, selectFrom: marker.length, selectTo: marker.length + inner.length };
    });
  }

  // Block syntax goes at the start of each selected line, on its own lines.
  function prefixLines(prefix: (index: number) => string, fallback: string) {
    const el = textarea.current;
    if (!el) return;
    const lineStart = value.lastIndexOf("\n", el.selectionStart - 1) + 1;
    el.setSelectionRange(lineStart, el.selectionEnd);
    replaceSelection((selected) => {
      const lines = (selected || fallback).split("\n");
      const before = lineStart > 0 && value[lineStart - 2] !== "\n" ? "\n" : "";
      const text = before + lines.map((line, index) => prefix(index) + line.replace(/^(#{1,3}\s+|[-*]\s+|\d+[.)]\s+|>\s?)/, "")).join("\n");
      return { text };
    });
  }

  function insertBlock(block: string) {
    replaceSelection(() => {
      const el = textarea.current!;
      const before = el.selectionStart > 0 && !value.slice(0, el.selectionStart).endsWith("\n\n") ? "\n\n" : "";
      return { text: `${before}${block}\n\n` };
    });
  }

  function addLink() {
    const url = window.prompt("Adresse du lien (une page du site comme /frais-livraison, ou https://…)");
    if (!url) return;
    replaceSelection((selected) => {
      const label = selected || "texte du lien";
      return { text: `[${label}](${url.trim()})`, selectFrom: 1, selectTo: 1 + label.length };
    });
  }

  async function uploadImage(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.set("image", file);
      const res = await apiFetch<{ data: { url: string } }>("/admin/articles/images", {
        method: "POST",
        body: formData,
        toast: false,
      });
      insertBlock(`![Décrivez la photo ici](${res.data.url})`);
    } catch (err) {
      showToast("Échec de l'envoi de l'image.", err instanceof ApiError ? err.message : undefined, "error");
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const tools = [
    { id: "h2", label: "Titre de section", icon: Heading2 },
    { id: "h3", label: "Sous-titre", icon: Heading3 },
    { id: "bold", label: "Gras", icon: Bold },
    { id: "italic", label: "Italique", icon: Italic },
    { id: "list", label: "Liste à puces", icon: List },
    { id: "ordered", label: "Liste numérotée", icon: ListOrdered },
    { id: "tip", label: "Encadré astuce", icon: Lightbulb },
    { id: "link", label: "Lien", icon: Link2 },
    { id: "rule", label: "Séparateur", icon: Minus },
  ] as const;

  // Only ever called from a click (it reads the textarea's selection).
  function runTool(id: (typeof tools)[number]["id"]) {
    switch (id) {
      case "h2":
        return prefixLines(() => "## ", "Titre de section");
      case "h3":
        return prefixLines(() => "### ", "Sous-titre");
      case "bold":
        return wrap("**", "texte en gras");
      case "italic":
        return wrap("*", "texte en italique");
      case "list":
        return prefixLines(() => "- ", "élément");
      case "ordered":
        return prefixLines((i) => `${i + 1}. `, "étape");
      case "tip":
        return prefixLines(() => "> ", "Astuce : …");
      case "link":
        return addLink();
      case "rule":
        return insertBlock("---");
    }
  }

  return (
    <div className="overflow-hidden rounded-lg border border-white/10 bg-white/5 focus-within:border-brand-orange/60">
      <div className="flex flex-wrap items-center gap-1 border-b border-white/10 px-2 py-1.5">
        <div className="mr-2 flex rounded-md bg-white/5 p-0.5 text-xs">
          {(["write", "preview"] as const).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={`rounded px-2.5 py-1 font-medium ${tab === item ? "bg-white/10 text-white" : "text-white/50 hover:text-white"}`}
            >
              {item === "write" ? "Écrire" : "Aperçu"}
            </button>
          ))}
        </div>
        {tab === "write" && (
          <>
            {tools.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => runTool(id)}
                aria-label={label}
                title={label}
                className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <Icon className="h-4 w-4" />
              </button>
            ))}
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              aria-label="Insérer une image"
              title="Insérer une image"
              className="rounded-md p-1.5 text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-50"
            >
              {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => uploadImage(e.target.files?.[0])}
            />
          </>
        )}
        <span className="ml-auto pr-1 text-xs text-white/30">{value.trim().length} caractères</span>
      </div>

      {tab === "write" ? (
        <textarea
          ref={textarea}
          value={value}
          maxLength={maxLength}
          rows={rows}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="block w-full resize-y bg-transparent px-3 py-2.5 font-mono text-sm leading-relaxed text-white outline-none placeholder:text-white/25"
        />
      ) : (
        <div className="max-h-[640px] min-h-[200px] overflow-y-auto px-4 py-3">
          <MarkdownPreview source={value} />
        </div>
      )}
    </div>
  );
}
