import { expect, test } from "@playwright/test";

// Images minimales valides (signatures PNG / JPEG) : le serveur vérifie le contenu réel du fichier.
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);

test("le vendeur envoie sa pièce d'identité, l'admin la valide", async ({ page, browser }) => {
  const email = `kyc-${Date.now()}@example.com`;

  // 1. Inscription puis envoi des 3 photos depuis « Profil & KYC »
  await page.goto("/inscription");
  await page.getByLabel("Nom complet").fill("Fatou Ndiaye");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mot de passe").fill("motdepasse123");
  await page.getByLabel("Pays").selectOption("CMR");
  await page.getByLabel("Opérateur Mobile Money").selectOption("MTN_MOMO_CMR");
  await page.getByLabel("Numéro Mobile Money").fill("690000021");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page).toHaveURL(/\/vendeur/);
  await page.goto("/vendeur/profil");
  await page.locator("#kyc-front").setInputFiles({ name: "recto.png", mimeType: "image/png", buffer: PNG });
  await page.locator("#kyc-back").setInputFiles({ name: "verso.jpg", mimeType: "image/jpeg", buffer: JPG });
  await page.locator("#kyc-selfie").setInputFiles({ name: "selfie.jpg", mimeType: "image/jpeg", buffer: JPG });
  await page.getByRole("button", { name: "Envoyer pour vérification" }).click();
  await expect(page.getByText("Vérification en cours")).toBeVisible();

  // 2. L'administrateur (autre session) voit le dossier et le valide
  const adminCtx = await browser.newContext({ ...test.info().project.use });
  const admin = await adminCtx.newPage();
  await admin.goto("/connexion");
  await admin.getByLabel("Email").fill("admin-e2e@paylinko.app");
  await admin.getByLabel("Mot de passe").fill("adminpass123");
  await admin.getByRole("button", { name: "Se connecter" }).click();
  await expect(admin).toHaveURL(/\/admin$/);
  await expect(admin.getByRole("heading", { name: "Vue d'ensemble" })).toBeVisible();
  await admin.goto("/admin/kyc");
  const card = admin.locator("li", { hasText: email });
  await expect(card.getByAltText("Recto de Fatou Ndiaye")).toBeVisible();
  await card.getByRole("button", { name: /Valider l'identité/ }).click();
  await expect(admin.getByText(/Identité de Fatou Ndiaye validée/)).toBeVisible();

  // 3. Côté vendeur, le statut est à jour
  await page.reload();
  await expect(page.getByText("Identité vérifiée").first()).toBeVisible();
  await adminCtx.close();
});
