/**
 * Design system PayLinko, repris des captures de référence :
 * fond blanc, barre latérale gris très clair, texte presque noir, boutons noirs arrondis,
 * vert pour l'élément actif et les succès, terracotta pour l'accent du logo.
 * TOUTES les couleurs sont ici : pour changer le thème, modifier uniquement ce fichier.
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ["./index.html", "./demo.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#18181B", soft: "#2A2D2B" },
        // Boutons principaux : noir légèrement vert (bouton « Confirmer » / « Payer » des captures)
        primary: { DEFAULT: "#1B1F1C", hover: "#323833", soft: "#F4F4F5" },
        // Vert de l'élément actif du menu, des liens et des succès
        brand: { DEFAULT: "#3E7C4F", soft: "#D8F1DD", ink: "#24512F" },
        // Terracotta (accent du logo, carte « US » des captures)
        accent: { DEFAULT: "#CF6A45", soft: "#FBEDE7" },
        // Conservé pour compatibilité : vert clair de mise en avant
        acid: { DEFAULT: "#D8F1DD", ink: "#24512F" },
        surface: { DEFAULT: "#FAFAFA", card: "#FFFFFF" },
        line: "#E4E4E7",
        muted: "#71717A",
        slate: { link: "#4B5A7A" },
        ok: { bg: "#E8F6EC", fg: "#2D7A45" },
        wait: { bg: "#FFF4E5", fg: "#9A5B00" },
        bad: { bg: "#FDECEC", fg: "#B42318" },
      },
      fontFamily: {
        display: ['"Plus Jakarta Sans"', "Inter", "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      borderRadius: { ctl: "8px", card: "12px" },
      minHeight: { touch: "44px" },
      minWidth: { touch: "44px" },
    },
  },
  plugins: [],
};
