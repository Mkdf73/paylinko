/**
 * Faux serveur pour l'aperçu (artefact) : intercepte fetch("/api/...") et reproduit les règles du
 * backend avec le prestataire mock. Tout est en mémoire ; rien ne quitte le navigateur.
 */
import catalogJson from "./catalog.json";

type Op = { code: string; name: string; deposits: boolean; payouts: boolean; min_amount: number | null; max_amount: number | null };
type Country = { code: string; name: string; currency: string; currency_exponent: number; prefix: string; operators: Op[] };
const CATALOG = catalogJson as Country[];

const DELAY_MS = 4000;
const COMMISSION_RATE = 0.1;

interface U {
  id: string; full_name: string; email: string; password: string; country: string; currency: string; role: "seller" | "admin";
  kyc_status: string; kyc_note: string | null; payout_operator: string; payout_phone: string; is_blocked: boolean; created_at: string;
}
interface P {
  id: string; seller_id: string; name: string; description: string; price: number; currency: string; slug: string; is_active: boolean;
  cover_url: string | null; file_url: string | null; file_name: string | null; file_size: number | null; created_at: string;
}
interface O {
  id: string; product_id: string; seller_id: string; customer_name: string; customer_email: string; phone: string; country: string; operator: string;
  amount: number; currency: string; status: "pending" | "success" | "failed"; outcome: "s" | "f" | "p"; failure_reason: string | null; created_at: string; paid_at: string | null;
}
interface Payout { id: string; order_id: string; seller_id: string; gross: number; commission: number; net: number; status: string; phone: string; created_at: string; completed_at: string | null }
interface Tok { token: string; order_id: string; expires_at: number }

const db = { users: [] as U[], products: [] as P[], orders: [] as O[], payouts: [] as Payout[], tokens: [] as Tok[] };

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(16).slice(2) + Date.now().toString(16));
const iso = (t = Date.now()) => new Date(t).toISOString();
const exp = (cur: string) => CATALOG.find((c) => c.currency === cur)?.currency_exponent ?? 2;

class HttpError extends Error {
  constructor(public status: number, public detail: string) {
    super(detail);
  }
}
const fail = (status: number, detail: string): never => {
  throw new HttpError(status, detail);
};

function publicUser(u: U) {
  const { password: _p, ...rest } = u;
  return rest;
}
function tokensFor(u: U) {
  return { access_token: `demo.${u.id}`, refresh_token: `demo-r.${u.id}`, token_type: "bearer" };
}
function authUser(headers: Headers): U {
  const h = headers.get("Authorization") ?? "";
  const u = db.users.find((x) => h === `Bearer demo.${x.id}`);
  if (!u) fail(401, "Session expirée");
  if (u!.is_blocked) fail(403, "Compte bloqué");
  return u!;
}

function normalize(phone: string, prefix: string) {
  let d = phone.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith(prefix) && d.length > prefix.length + 7) return d;
  return prefix + d.replace(/^0+/, "");
}
const plausible = (msisdn: string, prefix: string) => msisdn.length >= prefix.length + 7 && msisdn.length <= 15;
function mask(msisdn: string) {
  const p = msisdn.slice(0, 3), r = msisdn.slice(3);
  return `+${p} ${r[0]}XX XX XX ${r.slice(-2)}`;
}
function slugify(name: string) {
  const base = name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50) || "produit";
  return `${base}-${Math.random().toString(16).slice(2, 8)}`;
}
function split(gross: number, currency: string) {
  const unit = 10 ** exp(currency);
  const commission = Math.min(gross, Math.ceil((gross * COMMISSION_RATE) / unit) * unit);
  return { gross, commission, net: gross - commission };
}

function productOut(p: P) {
  return {
    id: p.id, name: p.name, description: p.description, price: p.price, currency: p.currency, slug: p.slug, is_active: p.is_active,
    cover_url: p.cover_url, file_name: p.file_name, file_size: p.file_size, created_at: p.created_at,
    sales_count: db.orders.filter((o) => o.product_id === p.id && o.status === "success").length,
  };
}

function validateAccount(country: string, operator: string, phone: string) {
  const c = CATALOG.find((x) => x.code === country);
  if (!c) fail(422, "Pays non pris en charge");
  const op = c!.operators.find((o) => o.code === operator && o.payouts);
  if (!op) fail(422, "Opérateur non disponible pour les versements dans ce pays");
  const msisdn = normalize(phone, c!.prefix);
  if (!plausible(msisdn, c!.prefix)) fail(422, "Numéro Mobile Money invalide");
  return { c: c!, msisdn };
}

function refreshOrder(o: O) {
  if (o.status !== "pending" || o.outcome === "p") return;
  if (Date.now() - Date.parse(o.created_at) < DELAY_MS) return;
  if (o.outcome === "f") {
    o.status = "failed";
    o.failure_reason = "Solde insuffisant (simulation).";
    return;
  }
  o.status = "success";
  o.paid_at = iso();
  db.tokens.push({ token: uid().replace(/-/g, ""), order_id: o.id, expires_at: Date.now() + 24 * 3600e3 });
  const seller = db.users.find((u) => u.id === o.seller_id)!;
  const s = split(o.amount, o.currency);
  const ok = seller.kyc_status === "approved";
  db.payouts.push({ id: uid(), order_id: o.id, seller_id: seller.id, ...s, status: ok ? "success" : "pending_kyc", phone: seller.payout_phone, created_at: o.paid_at!, completed_at: ok ? o.paid_at : null });
}

function orderStatus(o: O) {
  refreshOrder(o);
  const p = db.products.find((x) => x.id === o.product_id)!;
  const seller = db.users.find((u) => u.id === o.seller_id)!;
  const tok = o.status === "success" ? db.tokens.filter((t) => t.order_id === o.id).sort((a, b) => b.expires_at - a.expires_at)[0] : undefined;
  const valid = tok && tok.expires_at > Date.now();
  return {
    order_id: o.id, status: o.status, failure_reason: o.failure_reason, product_name: p.name, seller_name: seller.full_name,
    amount: o.amount, currency: o.currency, currency_exponent: exp(o.currency), customer_name: o.customer_name, customer_email: o.customer_email,
    operator: o.operator, phone_masked: mask(o.phone), created_at: o.created_at, paid_at: o.paid_at,
    download_url: valid ? `/api/download/${tok!.token}` : null, download_expires_at: valid ? iso(tok!.expires_at) : null,
    file_name: o.status === "success" ? p.file_name : null,
  };
}

const str = (f: FormData, k: string) => (f.get(k) as string | null) ?? undefined;

function saleOut(o: O) {
  const p = db.products.find((x) => x.id === o.product_id)!;
  const po = db.payouts.find((x) => x.order_id === o.id);
  return {
    id: o.id, created_at: o.created_at, product_name: p.name, customer_name: o.customer_name, customer_email: o.customer_email, phone_masked: mask(o.phone),
    country: o.country, operator: o.operator, amount: o.amount, currency: o.currency, status: o.status, net_amount: o.status === "success" && po ? po.net : null,
  };
}
function payoutOut(p: Payout) {
  const o = db.orders.find((x) => x.id === p.order_id)!;
  const prod = db.products.find((x) => x.id === o.product_id)!;
  const seller = db.users.find((u) => u.id === p.seller_id)!;
  return {
    id: p.id, order_id: p.order_id, product_name: prod.name, gross_amount: p.gross, commission_amount: p.commission, net_amount: p.net, currency: o.currency,
    operator: seller.payout_operator, phone_masked: mask(p.phone), status: p.status, attempts: p.status === "success" ? 1 : 0, last_error: null, created_at: p.created_at, completed_at: p.completed_at,
  };
}
function filterSales(u: U, status: string, period: string, q: string) {
  const days = ({ "7d": 7, "30d": 30, "90d": 90 } as Record<string, number>)[period];
  const now = new Date();
  const since = period === "today" ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : days ? Date.now() - days * 864e5 : 0;
  const needle = q.trim().toLowerCase();
  return db.orders
    .filter((o) => o.seller_id === u.id)
    .map((o) => (refreshOrder(o), o))
    .filter((o) => (!status || o.status === status) && Date.parse(o.created_at) >= since)
    .filter((o) => !needle || [o.customer_name, o.customer_email, db.products.find((p) => p.id === o.product_id)!.name].some((t) => t.toLowerCase().includes(needle)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}
function paginate<T>(items: T[], qs: URLSearchParams) {
  const page = Math.max(1, Number(qs.get("page") ?? 1));
  const size = Math.max(1, Number(qs.get("page_size") ?? 10));
  return { items: items.slice((page - 1) * size, page * size), total: items.length, page, page_size: size };
}

async function handle(method: string, path: string, headers: Headers, body: BodyInit | null | undefined, query = ""): Promise<[number, unknown]> {
  const json = () => (typeof body === "string" ? JSON.parse(body) : {});
  let m: RegExpMatchArray | null;

  if (path === "/api/health") return [200, { status: "ok", provider: "mock (aperçu)" }];
  if (path === "/api/config/countries") return [200, CATALOG.map((c) => ({ ...c, operators: c.operators.map(({ code, name, deposits, payouts }) => ({ code, name, deposits, payouts })) }))];

  if (path === "/api/auth/register" && method === "POST") {
    const d = json();
    if (!d.full_name || d.full_name.trim().length < 2) fail(422, "Indiquez votre nom complet");
    if (!/^\S+@\S+\.\S+$/.test(d.email ?? "")) fail(422, "Adresse email invalide");
    if ((d.password ?? "").length < 8) fail(422, "Le mot de passe doit contenir au moins 8 caractères");
    if (db.users.some((u) => u.email === d.email.toLowerCase())) fail(409, "Un compte existe déjà avec cet email");
    const { c, msisdn } = validateAccount(d.country, d.payout_operator, d.payout_phone ?? "");
    const u: U = {
      id: uid(), full_name: d.full_name.trim(), email: d.email.toLowerCase(), password: d.password, country: c.code, currency: c.currency, role: "seller",
      kyc_status: "none", kyc_note: null, payout_operator: d.payout_operator, payout_phone: msisdn, is_blocked: false, created_at: iso(),
    };
    db.users.push(u);
    return [201, { ...tokensFor(u), user: publicUser(u) }];
  }
  if (path === "/api/auth/login" && method === "POST") {
    const d = json();
    const u = db.users.find((x) => x.email === (d.email ?? "").toLowerCase() && x.password === d.password);
    if (!u) fail(401, "Email ou mot de passe incorrect");
    return [200, { ...tokensFor(u!), user: publicUser(u!) }];
  }
  if (path === "/api/auth/refresh" && method === "POST") {
    const d = json();
    const u = db.users.find((x) => d.refresh_token === `demo-r.${x.id}`);
    if (!u) fail(401, "Session expirée");
    return [200, tokensFor(u!)];
  }
  if (path === "/api/me") {
    const u = authUser(headers);
    if (method === "PATCH") {
      const d = json();
      if (d.full_name) u.full_name = d.full_name;
      if (d.payout_operator || d.payout_phone) {
        const { msisdn } = validateAccount(u.country, d.payout_operator ?? u.payout_operator, d.payout_phone ?? u.payout_phone);
        u.payout_operator = d.payout_operator ?? u.payout_operator;
        u.payout_phone = msisdn;
      }
    }
    return [200, publicUser(u)];
  }

  if (path === "/api/seller/products") {
    const u = authUser(headers);
    if (method === "GET") return [200, db.products.filter((p) => p.seller_id === u.id).sort((a, b) => b.created_at.localeCompare(a.created_at)).map(productOut)];
    const f = body as FormData;
    const name = (str(f, "name") ?? "").trim();
    const price = Number(str(f, "price"));
    if (name.length < 2) fail(422, "Nom trop court");
    if (!Number.isInteger(price) || price <= 0 || price % 10 ** exp(u.currency) !== 0) fail(422, "Prix invalide : indiquez un montant entier");
    const cover = f.get("cover") as File | null;
    const file = f.get("file") as File | null;
    if (cover && cover.size && !/^image\/(jpeg|png|webp)$/.test(cover.type)) fail(415, "Image refusée : JPG, PNG ou WebP uniquement");
    const p: P = {
      id: uid(), seller_id: u.id, name, description: str(f, "description") ?? "", price, currency: u.currency, slug: slugify(name), is_active: true,
      cover_url: cover && cover.size ? URL.createObjectURL(cover) : null, file_url: file && file.size ? URL.createObjectURL(file) : null,
      file_name: file && file.size ? file.name : null, file_size: file && file.size ? file.size : null, created_at: iso(),
    };
    db.products.push(p);
    return [201, productOut(p)];
  }
  if ((m = path.match(/^\/api\/seller\/products\/([\w-]+)$/))) {
    const u = authUser(headers);
    const p = db.products.find((x) => x.id === m![1] && x.seller_id === u.id);
    if (!p) fail(404, "Produit introuvable");
    if (method === "DELETE") {
      if (db.orders.some((o) => o.product_id === p!.id)) fail(409, "Ce produit a déjà des commandes : désactivez-le plutôt.");
      db.products = db.products.filter((x) => x !== p);
      return [204, null];
    }
    const f = body as FormData;
    const name = str(f, "name");
    if (name !== undefined) p!.name = name.trim();
    const price = str(f, "price");
    if (price !== undefined) {
      const n = Number(price);
      if (!Number.isInteger(n) || n <= 0 || n % 10 ** exp(p!.currency) !== 0) fail(422, "Prix invalide : indiquez un montant entier");
      p!.price = n;
    }
    const desc = str(f, "description");
    if (desc !== undefined) p!.description = desc;
    const active = str(f, "is_active");
    if (active !== undefined) p!.is_active = active === "true";
    const cover = f.get("cover") as File | null;
    if (cover && cover.size) p!.cover_url = URL.createObjectURL(cover);
    const file = f.get("file") as File | null;
    if (file && file.size) Object.assign(p!, { file_url: URL.createObjectURL(file), file_name: file.name, file_size: file.size });
    return [200, productOut(p!)];
  }

  if ((m = path.match(/^\/api\/public\/products\/(.+)$/))) {
    const p = db.products.find((x) => x.slug === decodeURIComponent(m![1]));
    if (!p) fail(404, "Produit introuvable");
    const seller = db.users.find((u) => u.id === p!.seller_id)!;
    return [200, {
      slug: p!.slug, name: p!.name, description: p!.description, price: p!.price, currency: p!.currency, currency_exponent: exp(p!.currency),
      cover_url: p!.cover_url, seller_name: seller.full_name, file_name: p!.file_name, file_size: p!.file_size,
      available: p!.is_active && !!p!.file_url && !seller.is_blocked,
    }];
  }

  if (path === "/api/payments" && method === "POST") {
    const d = json();
    const p = db.products.find((x) => x.slug === d.slug);
    if (!p) fail(404, "Produit introuvable");
    if (!p!.is_active || !p!.file_url) fail(409, "Ce produit n'est pas disponible à la vente");
    const c = CATALOG.find((x) => x.code === d.country);
    if (!c || c.currency !== p!.currency) fail(422, `Paiement impossible depuis ce pays pour un prix en ${p!.currency}`);
    const op = c!.operators.find((o) => o.code === d.operator && o.deposits);
    if (!op) fail(422, "Opérateur non disponible dans ce pays");
    const msisdn = normalize(d.phone ?? "", c!.prefix);
    if (!plausible(msisdn, c!.prefix)) fail(422, "Numéro Mobile Money invalide");
    const o: O = {
      id: uid(), product_id: p!.id, seller_id: p!.seller_id, customer_name: d.customer_name.trim(), customer_email: d.customer_email.toLowerCase(),
      phone: msisdn, country: c!.code, operator: op!.code, amount: p!.price, currency: p!.currency, status: "pending",
      outcome: msisdn.endsWith("00") ? "f" : msisdn.endsWith("99") ? "p" : "s", failure_reason: null, created_at: iso(), paid_at: null,
    };
    db.orders.push(o);
    return [201, { order_id: o.id, status: o.status }];
  }
  if ((m = path.match(/^\/api\/orders\/([\w-]+)\/status$/))) {
    const o = db.orders.find((x) => x.id === m![1]);
    if (!o) fail(404, "Commande introuvable");
    return [200, orderStatus(o!)];
  }
  if ((m = path.match(/^\/api\/orders\/([\w-]+)\/download-link$/)) && method === "POST") {
    const o = db.orders.find((x) => x.id === m![1]);
    if (!o || o.status !== "success") fail(404, "Commande introuvable");
    db.tokens.push({ token: uid().replace(/-/g, ""), order_id: o!.id, expires_at: Date.now() + 24 * 3600e3 });
    return [200, orderStatus(o!)];
  }

  if (path === "/api/seller/sales" || path === "/api/seller/sales/export") {
    const u = authUser(headers);
    const qs = new URLSearchParams(query);
    const rows = filterSales(u, qs.get("status") ?? "", qs.get("period") ?? "all", qs.get("q") ?? "");
    if (path.endsWith("/export")) {
      const head = "Référence;Date;Produit;Client;Email;Téléphone;Pays;Opérateur;Montant;Net vendeur;Devise;Statut";
      return [200, { csv: [head, ...rows.map((o) => { const x = saleOut(o); return [x.id, x.created_at.slice(0, 16).replace("T", " "), x.product_name, x.customer_name, x.customer_email, x.phone_masked, x.country, x.operator, x.amount, x.net_amount ?? "", x.currency, ({ success: "Succès", pending: "En attente", failed: "Échoué" } as Record<string, string>)[x.status]].join(";"); })].join("\n") }];
    }
    return [200, paginate(rows.map(saleOut), qs)];
  }
  if (path === "/api/seller/payouts") {
    const u = authUser(headers);
    const qs = new URLSearchParams(query);
    const st = qs.get("status");
    const rows = db.payouts.filter((p) => p.seller_id === u.id && (!st || p.status === st)).sort((a, b) => b.created_at.localeCompare(a.created_at));
    return [200, paginate(rows.map(payoutOut), qs)];
  }
  if (path === "/api/seller/stats") {
    const u = authUser(headers);
    db.orders.filter((o) => o.seller_id === u.id).forEach(refreshOrder);
    const mine = db.payouts.filter((p) => p.seller_id === u.id);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const month = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const ok = mine.filter((p) => p.status === "success");
    const sum = (list: Payout[]) => list.reduce((a, p) => a + p.net, 0);
    const key = (d: Date, withDay: boolean) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}${withDay ? "-" + String(d.getDate()).padStart(2, "0") : ""}`;
    const days = Array.from({ length: 7 }, (_, i) => key(new Date(today - (6 - i) * 864e5), true));
    const months = Array.from({ length: 12 }, (_, i) => key(new Date(now.getFullYear(), now.getMonth() - 11 + i, 1), false));
    const byKey = (k: string, withDay: boolean) => sum(ok.filter((p) => key(new Date(p.completed_at!), withDay) === k));
    const orders = db.orders.filter((o) => o.seller_id === u.id);
    const last = [...mine].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return [200, {
      currency: u.currency, currency_exponent: exp(u.currency),
      earned_today: sum(ok.filter((p) => Date.parse(p.completed_at!) >= today)),
      earned_month: sum(ok.filter((p) => Date.parse(p.completed_at!) >= month)),
      active_products: db.products.filter((p) => p.seller_id === u.id && p.is_active).length,
      last_payout: last ? payoutOut(last) : null,
      last_7_days: days.map((d) => ({ date: d, amount: byKey(d, true) })),
      recent_sales: filterSales(u, "success", "all", "").slice(0, 5).map(saleOut),
      pending_kyc_amount: sum(mine.filter((p) => p.status === "pending_kyc")),
      total_earned: sum(ok),
      sales_success: orders.filter((o) => o.status === "success").length,
      sales_pending: orders.filter((o) => o.status === "pending").length,
      sales_failed: orders.filter((o) => o.status === "failed").length,
      last_12_months: months.map((m) => ({ date: m, amount: byKey(m, false) })),
    }];
  }
  return fail(404, "Fonction disponible dans une prochaine phase");
}

/** Résout un lien /api/download/{token} en fichier (le bac à sable de l'aperçu bloque les vrais téléchargements). */
export function resolveDownload(href: string): { name: string; size: number | null; url: string } | null {
  const token = href.split("/api/download/")[1];
  const t = db.tokens.find((x) => x.token === token && x.expires_at > Date.now());
  const o = t && db.orders.find((x) => x.id === t.order_id && x.status === "success");
  const p = o && db.products.find((x) => x.id === o.product_id);
  return p && p.file_url ? { name: p.file_name ?? "fichier", size: p.file_size, url: p.file_url } : null;
}

export function lastPayout() {
  const p = db.payouts[db.payouts.length - 1];
  return p ? { ...p, currency: db.orders.find((o) => o.id === p.order_id)!.currency } : null;
}

function cover(title: string, a: string, b: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="660" cy="120" r="180" fill="#FFFFFF" opacity=".08"/><rect x="60" y="380" width="120" height="36" rx="18" fill="#FFFFFF"/><text x="120" y="405" font-family="Arial" font-weight="700" font-size="18" text-anchor="middle" fill="#18181B">PDF</text><text x="60" y="490" font-family="Arial" font-weight="700" font-size="46" fill="#fff">${title}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function seed() {
  const awa: U = {
    id: uid(), full_name: "Awa Diop", email: "demo@paylinko.app", password: "demo1234", country: "CMR", currency: "XAF", role: "seller",
    kyc_status: "approved", kyc_note: null, payout_operator: "MTN_MOMO_CMR", payout_phone: "237690000021", is_blocked: false, created_at: iso(Date.now() - 30 * 864e5),
  };
  db.users.push(awa);
  const pdf = (t: string) => URL.createObjectURL(new Blob([`%PDF-1.4\n% ${t} (exemple)\n`], { type: "application/pdf" }));
  db.products.push(
    {
      id: uid(), seller_id: awa.id, name: "Lancer son business en ligne", slug: "lancer-son-business-en-ligne-a1b2c3", price: 5000, currency: "XAF", is_active: true,
      description: "Le guide pas à pas pour vendre sur WhatsApp, TikTok et Instagram : trouver son produit, fixer son prix, encaisser en Mobile Money.\n\n48 pages, exemples concrets du Cameroun et du Sénégal.",
      cover_url: cover("Business en ligne", "#3E7C4F", "#1B1F1C"), file_url: pdf("guide"), file_name: "business-en-ligne.pdf", file_size: 2_457_600, created_at: iso(Date.now() - 5 * 864e5),
    },
    {
      id: uid(), seller_id: awa.id, name: "Pack 30 templates Canva", slug: "pack-30-templates-canva-d4e5f6", price: 2500, currency: "XAF", is_active: true,
      description: "30 visuels modifiables pour vos statuts et publications : promos, témoignages, annonces de lancement.",
      cover_url: cover("30 templates", "#CF6A45", "#6B2F1A"), file_url: pdf("templates"), file_name: "templates-canva.zip", file_size: 18_350_080, created_at: iso(Date.now() - 2 * 864e5),
    },
  );
}

/** Historique d'exemple : ventes réparties sur 12 mois pour remplir le tableau de bord. */
function seedHistory() {
  const awa = db.users[0];
  const [guide, pack] = db.products;
  const names = ["Luc Peio", "Mariam Sow", "Kevin Ndongo", "Aïcha Bello", "Paul Ebanda", "Fatou Ndiaye", "Serge Mbarga", "Grâce Atangana", "Ibrahim Diallo", "Nadège Fotso"];
  const ops = ["MTN_MOMO_CMR", "ORANGE_CMR"];
  let seedN = 7;
  const rnd = () => ((seedN = (seedN * 16807) % 2147483647) / 2147483647);
  const perMonth = [1, 0, 2, 1, 4, 3, 2, 5, 3, 6, 4, 5];
  const now = new Date();
  perMonth.forEach((n, i) => {
    for (let k = 0; k < n; k++) {
      const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1 + Math.floor(rnd() * 27), 8 + Math.floor(rnd() * 12), Math.floor(rnd() * 60));
      if (d.getTime() > Date.now() - 36e5) d.setTime(Date.now() - (2 + k) * 36e5);
      const p = rnd() > 0.35 ? guide : pack;
      const failed = rnd() < 0.15;
      const name = names[Math.floor(rnd() * names.length)];
      const o: O = {
        id: uid(), product_id: p.id, seller_id: awa.id, customer_name: name, customer_email: `${name.split(" ")[0].toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")}@exemple.com`,
        phone: `2376${Math.floor(50 + rnd() * 49)}${String(Math.floor(rnd() * 1e6)).padStart(6, "0")}`, country: "CMR", operator: ops[Math.floor(rnd() * 2)],
        amount: p.price, currency: "XAF", status: failed ? "failed" : "success", outcome: failed ? "f" : "s",
        failure_reason: failed ? "Solde insuffisant (simulation)." : null, created_at: iso(d.getTime()), paid_at: failed ? null : iso(d.getTime() + 9000),
      };
      db.orders.push(o);
      if (!failed) {
        const sp = split(o.amount, o.currency);
        db.payouts.push({ id: uid(), order_id: o.id, seller_id: awa.id, ...sp, status: "success", phone: awa.payout_phone, created_at: o.paid_at!, completed_at: o.paid_at });
      }
    }
  });
}

export function installDemoServer() {
  seed();
  seedHistory();
  try {
    localStorage.removeItem("pl_access");
    localStorage.removeItem("pl_refresh");
  } catch {
    /* ignore */
  }
  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const [path, query = ""] = url.replace(/^https?:\/\/[^/]+/, "").split("?");
    if (!path.startsWith("/api/")) return realFetch(input, init);
    await new Promise((r) => setTimeout(r, 180));
    try {
      const [status, data] = await handle((init?.method ?? "GET").toUpperCase(), path, new Headers(init?.headers), init?.body, query);
      if (data && typeof data === "object" && "csv" in data) return new Response("\ufeff" + (data as { csv: string }).csv, { status, headers: { "Content-Type": "text/csv; charset=utf-8" } });
      return new Response(status === 204 ? null : JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
    } catch (e) {
      const err = e instanceof HttpError ? e : new HttpError(500, "Erreur interne de l'aperçu");
      if (!(e instanceof HttpError)) console.error(e);
      return new Response(JSON.stringify({ detail: err.detail }), { status: err.status, headers: { "Content-Type": "application/json" } });
    }
  };
}
