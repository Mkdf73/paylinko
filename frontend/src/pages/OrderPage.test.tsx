import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import OrderPage from "./OrderPage";

const BASE = {
  order_id: "4f1c2d3e-0000-4000-8000-000000000001",
  failure_reason: null,
  product_name: "Guide e-commerce",
  seller_name: "Awa Diop",
  amount: 5000,
  currency: "XAF",
  currency_exponent: 0,
  customer_name: "Jean Kamga",
  customer_email: "jean@example.com",
  operator: "ORANGE_CMR",
  phone_masked: "+237 6XX XX XX 33",
  created_at: "2026-12-04T10:00:00Z",
  paid_at: null,
  download_url: null,
  download_expires_at: null,
  file_name: null,
};

function renderAt() {
  render(
    <MemoryRouter initialEntries={[`/commande/${BASE.order_id}`]}>
      <Routes>
        <Route path="/commande/:id" element={<OrderPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => vi.unstubAllGlobals());

it("attend la confirmation puis affiche le téléchargement quand le serveur confirme", async () => {
  const responses = [
    { ...BASE, status: "pending" },
    { ...BASE, status: "success", paid_at: "2026-12-04T10:00:05Z", download_url: "/api/download/tok", download_expires_at: "2026-12-05T10:00:05Z", file_name: "guide.pdf" },
  ];
  let i = 0;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(responses[Math.min(i++, 1)]), { status: 200 })));
  renderAt();
  expect(await screen.findByRole("heading", { name: "En attente" })).toBeInTheDocument();
  expect(await screen.findByRole("heading", { name: "Paiement confirmé" }, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /Télécharger guide.pdf/ })).toHaveAttribute("href", "/api/download/tok");
});

it("affiche l'échec sans lien de téléchargement", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ...BASE, status: "failed", failure_reason: "Solde insuffisant." }), { status: 200 })));
  renderAt();
  expect(await screen.findByRole("heading", { name: "Paiement non abouti" })).toBeInTheDocument();
  expect(screen.getByText(/Solde insuffisant/)).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /Télécharger/ })).not.toBeInTheDocument();
});

it("propose le lien de confirmation chez l'opérateur (flux par redirection, ex. Wave)", async () => {
  const order = { order_id: "o1", status: "pending", failure_reason: null, product_name: "Guide", seller_name: "Awa", amount: 3000, currency: "XOF", currency_exponent: 0, customer_name: "Jean", customer_email: "j@e.com", operator: "WAVE_SEN", phone_masked: "+221 7XX XX XX 67", created_at: new Date().toISOString(), paid_at: null, download_url: null, download_expires_at: null, file_name: null, authorization_url: "https://pay.wave.com/c/abc" };
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(order), { status: 200 })));
  render(
    <MemoryRouter initialEntries={["/commande/o1"]}>
      <Routes>
        <Route path="/commande/:id" element={<OrderPage />} />
      </Routes>
    </MemoryRouter>
  );
  const link = await screen.findByRole("link", { name: /Confirmer le paiement/ });
  expect(link).toHaveAttribute("href", "https://pay.wave.com/c/abc");
});
