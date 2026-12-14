"use client";

const INTRO_MAX_LENGTH = 5000;

/**
 * The "Texte d'introduction" block of the category and brand forms: the
 * text shown at the top of the storefront page and used as its Google
 * snippet, in French and English (the English page never falls back to the
 * French text).
 */
export function IntroSection({
  subject,
  fr,
  en,
  onFrChange,
  onEnChange,
}: {
  /** "la catégorie" / "la marque" */
  subject: string;
  fr: string;
  en: string;
  onFrChange: (value: string) => void;
  onEnChange: (value: string) => void;
}) {
  return (
    <div className="rounded-2xl border border-white/5 bg-white/[0.03] p-6">
      <h2 className="mb-1 text-sm font-semibold text-white/70">Texte d&apos;introduction (référencement)</h2>
      <p className="mb-5 text-xs text-white/40">
        Affiché en haut de la page de {subject} et repris par Google sous le lien. 2 à 4 phrases qui
        décrivent ce qu&apos;on y trouve (types de produits, marques, usages). Laissez une ligne vide pour
        commencer un nouveau paragraphe. Sans texte anglais, la page anglaise n&apos;affiche pas
        d&apos;introduction.
      </p>

      <div className="grid grid-cols-1 gap-5">
        <IntroField label="Français" value={fr} onChange={onFrChange} />
        <IntroField label="Anglais" value={en} onChange={onEnChange} />
      </div>
    </div>
  );
}

function IntroField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label className="block text-sm text-white/70">{label}</label>
        <span className="text-xs text-white/30">{value.trim().length} caractères</span>
      </div>
      <textarea
        value={value}
        maxLength={INTRO_MAX_LENGTH}
        onChange={(e) => onChange(e.target.value)}
        rows={5}
        className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-sm leading-relaxed text-white outline-none focus:border-brand-orange/60"
      />
    </div>
  );
}
