/**
 * Design system PayLinko — TOUTES les couleurs sont ici.
 * Pour changer le thème, modifier uniquement ce fichier.
 * @type {import('tailwindcss').Config}
 */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#0E0B2E", soft: "#1C1847" },
        primary: { DEFAULT: "#4F2BFF", hover: "#3A1BD6", soft: "#EEEAFF" },
        acid: { DEFAULT: "#C6FF3D", ink: "#0E0B2E" },
        surface: { DEFAULT: "#F7F7FB", card: "#FFFFFF" },
        line: "#E6E4F0",
        muted: "#5B5875",
        ok: { bg: "#E3F6EC", fg: "#0B6B48" },
        wait: { bg: "#FFF1DE", fg: "#8A4B00" },
        bad: { bg: "#FDE7E7", fg: "#A51C1C" },
      },
      fontFamily: {
        display: ['"Space Grotesk"', "Inter", "system-ui", "sans-serif"],
        sans: ["Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      borderRadius: { ctl: "11px", card: "18px" },
      minHeight: { touch: "44px" },
      minWidth: { touch: "44px" },
    },
  },
  plugins: [],
};
