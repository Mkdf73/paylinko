export type Role = "seller" | "admin";
export type KycStatus = "none" | "pending" | "approved" | "rejected";
export type OrderStatus = "pending" | "success" | "failed";
export type PayoutStatus = "pending_kyc" | "processing" | "success" | "failed";

export interface User {
  id: string;
  full_name: string;
  email: string;
  country: string;
  currency: string;
  role: Role;
  kyc_status: KycStatus;
  kyc_note: string | null;
  payout_operator: string | null;
  payout_phone: string | null;
  is_blocked: boolean;
  created_at: string;
}

export interface Operator { code: string; name: string; deposits: boolean; payouts: boolean }
export interface Country { code: string; name: string; currency: string; currency_exponent: number; prefix: string; operators: Operator[] }

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  slug: string;
  is_active: boolean;
  cover_url: string | null;
  file_name: string | null;
  file_size: number | null;
  created_at: string;
  sales_count: number;
}

export interface PublicProduct {
  slug: string;
  name: string;
  description: string;
  price: number;
  currency: string;
  currency_exponent: number;
  cover_url: string | null;
  seller_name: string;
  file_name: string | null;
  file_size: number | null;
  available: boolean;
}

export interface OrderStatusInfo {
  order_id: string;
  status: OrderStatus;
  failure_reason: string | null;
  product_name: string;
  seller_name: string;
  amount: number;
  currency: string;
  currency_exponent: number;
  customer_name: string;
  customer_email: string;
  operator: string;
  phone_masked: string;
  created_at: string;
  paid_at: string | null;
  download_url: string | null;
  download_expires_at: string | null;
  file_name: string | null;
  authorization_url?: string | null;
}

export interface Sale {
  id: string;
  created_at: string;
  product_name: string;
  customer_name: string;
  customer_email: string;
  phone_masked: string;
  country: string;
  operator: string;
  amount: number;
  currency: string;
  status: OrderStatus;
  net_amount: number | null;
}

export interface Payout {
  id: string;
  order_id: string;
  product_name: string;
  gross_amount: number;
  commission_amount: number;
  net_amount: number;
  currency: string;
  operator: string;
  phone_masked: string;
  status: PayoutStatus;
  attempts: number;
  last_error: string | null;
  created_at: string;
  completed_at: string | null;
}

export interface PageOf<T> { items: T[]; total: number; page: number; page_size: number }

export interface SellerStats {
  currency: string;
  currency_exponent: number;
  earned_today: number;
  earned_month: number;
  active_products: number;
  last_payout: Payout | null;
  last_7_days: { date: string; amount: number }[];
  recent_sales: Sale[];
  pending_kyc_amount: number;
  total_earned: number;
  sales_success: number;
  sales_pending: number;
  sales_failed: number;
  last_12_months: { date: string; amount: number }[];
}

export interface CurrencyAmount { currency: string; amount: number }
export interface AdminOverview {
  volume_today: CurrencyAmount[];
  commission_today: CurrencyAmount[];
  active_sellers: number;
  failed_payouts: number;
  pending_kyc: number;
  total_sellers: number;
  volume_total: CurrencyAmount[];
  commission_total: CurrencyAmount[];
  sales_today: number;
}
export interface KycDoc { id: string; kind: "id_front" | "id_back" | "selfie"; status: string; created_at: string }
export interface AdminKyc { user: User; documents: KycDoc[] }
export interface AdminPayout extends Payout { seller_name: string; seller_email: string }
export interface AdminTransaction extends Sale { seller_name: string; commission_amount: number | null; payout_status: PayoutStatus | null }
export interface AdminUser extends User { products_count: number; sales_count: number }
