import "@testing-library/jest-dom/vitest";

// jsdom ne fournit pas les URL d'objets (aperçus d'images).
if (!URL.createObjectURL) {
  URL.createObjectURL = () => "blob:test";
  URL.revokeObjectURL = () => undefined;
}
