// Public contact details, shared by client components (WhatsApp buttons) and
// server code (schema.org data in lib/structuredData.ts) — a plain module so
// both sides can import it (a constant exported from a "use client" file
// can't be read as a value from a Server Component).
// wa.me needs the number in plain international digits, no "+".
export const WHATSAPP_NUMBER = "237688407756";

export const CONTACT_EMAIL = "contact@shopitech.cm";

// Official social accounts — footer icons and schema.org sameAs (which helps
// Google tie these profiles to the site as one brand). Bare profile URLs: the
// share links they came from carried tracking params (?_r=, ?_t=, ?knvt=,
// ?rdid=...).
export const SOCIAL_LINKS = [
  { name: "Facebook", url: "https://www.facebook.com/Shopitechsarl", icon: "/icon/footer/social-facebook.svg" },
  { name: "Instagram", url: "https://www.instagram.com/_shopitech_/", icon: "/icon/footer/social-instagram.svg" },
  { name: "TikTok", url: "https://www.tiktok.com/@shopitech_officiel", icon: "/icon/footer/social-tiktok.svg" },
] as const;
