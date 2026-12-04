import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AdminKycPage } from "./Admin";

const USER = { id: "u1", full_name: "Awa Diop", email: "awa@example.com", country: "CMR", currency: "XAF", role: "seller", kyc_status: "pending", kyc_note: null, payout_operator: "MTN_MOMO_CMR", payout_phone: "237677112233", is_blocked: false, created_at: "2026-01-01T00:00:00Z" };
const DOCS = ["id_front", "id_back", "selfie"].map((kind, i) => ({ id: `d${i}`, kind, status: "pending", created_at: "2026-01-02T00:00:00Z" }));

it("affiche les pièces et valide l'identité", async () => {
  let pending = true;
  const posts: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const u = String(url);
      if (init?.method === "POST") {
        posts.push(u);
        pending = false;
        return new Response(JSON.stringify({ ...USER, kyc_status: "approved" }));
      }
      if (u.includes("/documents/")) return new Response(new Blob(["img"], { type: "image/png" }));
      if (u.includes("countries")) return new Response("[]");
      return new Response(JSON.stringify(pending ? [{ user: USER, documents: DOCS }] : []));
    })
  );
  render(
    <MemoryRouter>
      <AdminKycPage />
    </MemoryRouter>
  );
  expect(await screen.findByText("Awa Diop")).toBeInTheDocument();
  expect(await screen.findByAltText("Recto de Awa Diop")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Valider l'identité/ }));
  expect(await screen.findByText(/ses versements en attente partent maintenant/)).toBeInTheDocument();
  expect(posts).toEqual(["/api/admin/kyc/u1/approve"]);
  expect(await screen.findByText("Aucun dossier à traiter")).toBeInTheDocument();
});
