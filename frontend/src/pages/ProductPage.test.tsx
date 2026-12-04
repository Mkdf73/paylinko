import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import ProductPage from "./ProductPage";

const PRODUCT = { slug: "guide-abc", name: "Guide e-commerce", description: "Desc", price: 5000, currency: "XAF", currency_exponent: 0, cover_url: null, seller_name: "Awa", file_name: "guide.pdf", file_size: 2048, available: true };
const COUNTRIES = [
  { code: "CMR", name: "Cameroun", currency: "XAF", currency_exponent: 0, prefix: "237", operators: [{ code: "MTN_MOMO_CMR", name: "MTN MoMo", deposits: true, payouts: true }] },
  { code: "GAB", name: "Gabon", currency: "XAF", currency_exponent: 0, prefix: "241", operators: [{ code: "AIRTEL_GAB", name: "Airtel Money", deposits: true, payouts: true }] },
  { code: "KEN", name: "Kenya", currency: "KES", currency_exponent: 2, prefix: "254", operators: [{ code: "MPESA_KEN", name: "M-Pesa", deposits: true, payouts: true }] },
];

it("affiche le produit et ne propose que les pays de sa devise", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes("countries") ? COUNTRIES : PRODUCT), { status: 200 })));
  render(
    <MemoryRouter initialEntries={["/p/guide-abc"]}>
      <Routes>
        <Route path="/p/:slug" element={<ProductPage />} />
      </Routes>
    </MemoryRouter>
  );
  expect(await screen.findByRole("heading", { name: "Guide e-commerce" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Payer" })).toBeInTheDocument();
  const select = screen.getByLabelText("Pays");
  await within(select).findByRole("option", { name: "+237 Cameroun" });
  expect(within(select).getByRole("option", { name: "+241 Gabon" })).toBeInTheDocument();
  expect(within(select).queryByRole("option", { name: /Kenya/ })).not.toBeInTheDocument();
  expect(screen.getByText("5 000 XAF")).toBeInTheDocument();
});
