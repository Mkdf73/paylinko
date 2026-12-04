import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AuthProvider } from "@/lib/auth";
import Profile from "./Profile";

const USER = { id: "u1", full_name: "Awa Diop", email: "awa@example.com", country: "CMR", currency: "XAF", role: "seller", kyc_status: "rejected", kyc_note: "Photo du recto floue", payout_operator: "MTN_MOMO_CMR", payout_phone: "237677112233", is_blocked: false, created_at: "2026-01-01T00:00:00Z" };
const COUNTRIES = [{ code: "CMR", name: "Cameroun", currency: "XAF", currency_exponent: 0, prefix: "237", operators: [{ code: "MTN_MOMO_CMR", name: "MTN MoMo", deposits: true, payouts: true }] }];

function setup() {
  localStorage.setItem("pl_access", "x");
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      const u = String(url);
      const body = u.includes("countries") ? COUNTRIES : u.endsWith("/api/me/kyc") ? (init?.method === "POST" ? { ...USER, kyc_status: "pending", kyc_note: null } : []) : USER;
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
  render(
    <MemoryRouter>
      <AuthProvider>
        <Profile />
      </AuthProvider>
    </MemoryRouter>
  );
  return calls;
}

afterEach(() => localStorage.clear());

it("affiche le motif de refus et exige les trois photos", async () => {
  const calls = setup();
  expect(await screen.findByText("Photo du recto floue")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Envoyer pour vérification" }));
  expect(await screen.findByText("Ajoutez les trois photos demandées.")).toBeInTheDocument();
  // un fichier non image est refusé côté navigateur
  const pdf = new File(["%PDF"], "doc.pdf", { type: "application/pdf" });
  fireEvent.change(screen.getByLabelText(/Recto de la pièce/), { target: { files: [pdf] } });
  expect(await screen.findByText(/Format non accepté/)).toBeInTheDocument();
  // envoi complet
  const img = (n: string) => new File(["x"], n, { type: "image/jpeg" });
  fireEvent.change(screen.getByLabelText(/Recto de la pièce/), { target: { files: [img("a.jpg")] } });
  fireEvent.change(screen.getByLabelText(/Verso de la pièce/), { target: { files: [img("b.jpg")] } });
  fireEvent.change(screen.getByLabelText(/Selfie avec la pièce/), { target: { files: [img("c.jpg")] } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer pour vérification" }));
  expect(await screen.findByText("Vérification en cours")).toBeInTheDocument();
  const post = calls.find((c) => c.url.endsWith("/api/me/kyc") && c.init?.method === "POST");
  const form = post?.init?.body as FormData;
  expect(["id_front", "id_back", "selfie"].every((k) => form.has(k))).toBe(true);
});

it("demande le mot de passe avant de changer le numéro de réception", async () => {
  const calls = setup();
  const phone = await screen.findByLabelText("Numéro Mobile Money");
  fireEvent.change(phone, { target: { value: "+237 690 00 00 21" } });
  fireEvent.click(screen.getByRole("button", { name: "Modifier le compte" }));
  fireEvent.change(await screen.findByLabelText("Mot de passe actuel", { selector: "#pf-confirm" }), { target: { value: "secret123" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirmer" }));
  await vi.waitFor(() => expect(calls.some((c) => c.init?.method === "PATCH")).toBe(true));
  const body = JSON.parse(String(calls.find((c) => c.init?.method === "PATCH")?.init?.body));
  expect(body).toMatchObject({ payout_phone: "+237 690 00 00 21", current_password: "secret123" });
});
