import { Route, Routes } from "react-router-dom";
import { AppShell, RequireRole } from "@/components/Layouts";
import AuthPage from "@/pages/Auth";
import Home from "@/pages/Home";
import NotFound from "@/pages/NotFound";
import OrderPage from "@/pages/OrderPage";
import ProductPage from "@/pages/ProductPage";
import Products from "@/pages/seller/Products";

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
          <Route index element={<p>Tableau de bord (phase 4)</p>} />
          <Route path="produits" element={<Products />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
