import { Route, Routes } from "react-router-dom";
import { AppShell, RequireRole } from "@/components/Layouts";
import { AdminHome, AdminKycPage, AdminPayoutsPage, AdminTransactionsPage, AdminUsersPage } from "@/pages/admin/Admin";
import AuthPage from "@/pages/Auth";
import Home from "@/pages/Home";
import NotFound from "@/pages/NotFound";
import OrderPage from "@/pages/OrderPage";
import ProductPage from "@/pages/ProductPage";
import Dashboard from "@/pages/seller/Dashboard";
import Faq from "@/pages/seller/Faq";
import Payouts from "@/pages/seller/Payouts";
import Products, { ProductDetail, ProductEditor } from "@/pages/seller/Products";
import Profile from "@/pages/seller/Profile";
import Sales from "@/pages/seller/Sales";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/connexion" element={<AuthPage mode="login" />} />
      <Route path="/inscription" element={<AuthPage mode="register" />} />
      <Route path="/p/:slug" element={<ProductPage />} />
      <Route path="/commande/:id" element={<OrderPage />} />
      <Route element={<RequireRole role="seller" />}>
        <Route path="/vendeur" element={<AppShell />}>
          <Route index element={<Dashboard />} />
          <Route path="produits" element={<Products />} />
          <Route path="produits/creer" element={<ProductEditor />} />
          <Route path="produits/:id" element={<ProductDetail />} />
          <Route path="produits/:id/modifier" element={<ProductEditor />} />
          <Route path="ventes" element={<Sales />} />
          <Route path="versements" element={<Payouts />} />
          <Route path="profil" element={<Profile />} />
          <Route path="faq" element={<Faq />} />
        </Route>
      </Route>
      <Route element={<RequireRole role="admin" />}>
        <Route path="/admin" element={<AppShell admin />}>
          <Route index element={<AdminHome />} />
          <Route path="kyc" element={<AdminKycPage />} />
          <Route path="versements" element={<AdminPayoutsPage />} />
          <Route path="transactions" element={<AdminTransactionsPage />} />
          <Route path="vendeurs" element={<AdminUsersPage />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
