import { expect, test } from "@playwright/test";

const PDF = Buffer.from("%PDF-1.4\n%PayLinko E2E\n" + "0".repeat(64));
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64)]);

test("un vendeur crée un produit, un client l'achète en Mobile Money (mock) et le télécharge", async ({ page, context }) => {
  const email = `vendeur-${Date.now()}@example.com`;

  // 1. Inscription vendeur
  await page.goto("/inscription");
  await page.getByLabel("Nom complet").fill("Awa Diop");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Mot de passe").fill("motdepasse123");
  await page.getByLabel("Pays").selectOption("CMR");
  await page.getByLabel("Opérateur Mobile Money").selectOption("MTN_MOMO_CMR");
  await page.getByLabel("Numéro Mobile Money").fill("690000021");
  await page.getByRole("button", { name: "Créer mon compte" }).click();
  await expect(page).toHaveURL(/\/vendeur/);

  // 2. Création du produit
  await page.goto("/vendeur/produits");
  await page.getByRole("link", { name: "Créer un lien" }).first().click();
  await page.getByLabel("Nom produit").fill("Guide E2E");
  await page.getByLabel("Prix", { exact: true }).fill("5000");
  await page.getByLabel("Description").fill("Le guide de test.");
  await page.locator("#cover").setInputFiles({ name: "couverture.png", mimeType: "image/png", buffer: PNG });
  await page.locator("#file").setInputFiles({ name: "guide.pdf", mimeType: "application/pdf", buffer: PDF });
  await page.getByRole("button", { name: "Créer le lien" }).click();
  await expect(page.getByText("Guide E2E", { exact: true })).toBeVisible();

  // 3. Lien du produit
  const href = await page.getByRole("link", { name: "Voir la page publique" }).getAttribute("href");
  expect(href).toMatch(/^\/p\/guide-e2e-/);

  // 4. Le client (autre navigateur, sans session) paie depuis son téléphone
  const buyer = await context.browser()!.newContext({ ...test.info().project.use, baseURL: test.info().project.use.baseURL });
  const client = await buyer.newPage();
  await client.goto(href!);
  await expect(client.getByRole("heading", { name: "Guide E2E" })).toBeVisible();
  await client.getByLabel("Nom et prénom").fill("Jean Kamga");
  await client.getByLabel("Email").fill("jean@example.com");
  await client.getByLabel("Pays").selectOption("CMR");
  await client.getByLabel("Numéro mobile money").fill("677112233");
  await client.getByLabel("Opérateur").selectOption("ORANGE_CMR");
  await client.getByRole("button", { name: "Payer" }).click();

  // 5. Attente de la confirmation de l'agrégateur, puis téléchargement
  await expect(client).toHaveURL(/\/commande\//);
  await expect(client.getByRole("heading", { name: "En attente" })).toBeVisible();
  await expect(client.getByRole("heading", { name: "Paiement confirmé" })).toBeVisible({ timeout: 20_000 });
  const [download] = await Promise.all([client.waitForEvent("download"), client.getByRole("link", { name: /Télécharger guide.pdf/ }).click()]);
  expect(download.suggestedFilename()).toBe("guide.pdf");
  await buyer.close();

  // 6. Le vendeur voit la vente et sa part de 90 % (en attente de KYC tant que l'identité n'est pas vérifiée)
  await page.goto("/vendeur/ventes");
  await expect(page.locator("text=Jean Kamga >> visible=true").first()).toBeVisible();
  await expect(page.locator("text=5 000 XAF >> visible=true").first()).toBeVisible();
  await page.goto("/vendeur/versements");
  await expect(page.locator("text=4 500 XAF >> visible=true").first()).toBeVisible();
});

test("un numéro refusé affiche l'échec et aucun téléchargement", async ({ page, request }) => {
  const email = `vendeur2-${Date.now()}@example.com`;
  const reg = await request.post("/api/auth/register", {
    data: { full_name: "Moussa Ba", email, password: "motdepasse123", country: "CMR", payout_operator: "MTN_MOMO_CMR", payout_phone: "690000022" },
  });
  expect(reg.ok()).toBeTruthy();
  const { access_token } = await reg.json();
  const created = await request.post("/api/seller/products", {
    headers: { Authorization: `Bearer ${access_token}` },
    multipart: { name: "Pack E2E", price: "2000", description: "", file: { name: "pack.pdf", mimeType: "application/pdf", buffer: PDF } },
  });
  expect(created.ok()).toBeTruthy();
  const { slug } = await created.json();

  await page.goto(`/p/${slug}`);
  await page.getByLabel("Nom et prénom").fill("Jean Kamga");
  await page.getByLabel("Email").fill("jean@example.com");
  await page.getByLabel("Pays").selectOption("CMR");
  await page.getByLabel("Opérateur").selectOption("MTN_MOMO_CMR");
  await page.getByLabel("Numéro mobile money").fill("677112200"); // finit par 00 -> refusé (mock)
  await page.getByRole("button", { name: /Payer/ }).click();
  await expect(page.getByRole("heading", { name: "Paiement non abouti" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: /Télécharger/ })).toHaveCount(0);
});
