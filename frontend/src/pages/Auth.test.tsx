import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AuthProvider } from "@/lib/auth";
import AuthPage from "./Auth";

const COUNTRIES = [{ code: "CMR", name: "Cameroun", currency: "XAF", currency_exponent: 0, prefix: "237", operators: [{ code: "MTN_MOMO_CMR", name: "MTN MoMo", deposits: true, payouts: true }] }];

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(JSON.stringify(String(url).includes("countries") ? COUNTRIES : { detail: "x" }), { status: String(url).includes("countries") ? 200 : 401 })));
});

it("l'inscription propose les opérateurs du pays choisi", async () => {
  render(
    <MemoryRouter>
      <AuthProvider>
        <AuthPage mode="register" />
      </AuthProvider>
    </MemoryRouter>
  );
  const country = await screen.findByLabelText("Pays");
  await screen.findByRole("option", { name: "Cameroun (XAF)" });
  const op = screen.getByLabelText("Opérateur Mobile Money");
  expect(op).toBeDisabled();
  await userEvent.selectOptions(country, "CMR");
  expect(op).toBeEnabled();
  expect(screen.getByRole("option", { name: "MTN MoMo" })).toBeInTheDocument();
  expect(screen.getByText("+237")).toBeInTheDocument();
});

it("refuse un mot de passe trop court sans appeler l'API", async () => {
  render(
    <MemoryRouter>
      <AuthProvider>
        <AuthPage mode="register" />
      </AuthProvider>
    </MemoryRouter>
  );
  await userEvent.type(screen.getByLabelText("Mot de passe"), "court");
  await userEvent.click(screen.getByRole("button", { name: "Créer mon compte" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("8 caractères");
});
