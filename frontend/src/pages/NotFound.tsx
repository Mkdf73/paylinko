import { Link } from "react-router-dom";
import { Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <Logo />
      <h1 className="text-3xl font-bold">Page introuvable</h1>
      <p className="text-muted">Le lien est peut-être incorrect ou le produit n&apos;existe plus.</p>
      <Link to="/" className="btn-primary">
        Retour à l&apos;accueil
      </Link>
    </div>
  );
}
