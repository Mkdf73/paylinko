import { useEffect, useState } from "react";
import { api } from "./api";
import type { Country } from "./types";

let countriesCache: Promise<Country[]> | null = null;

export function useCountries() {
  const [countries, setCountries] = useState<Country[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    countriesCache ??= api<Country[]>("/api/config/countries", { auth: false }).catch((e) => {
      countriesCache = null;
      throw e;
    });
    countriesCache.then(setCountries).catch((e: Error) => setError(e.message));
  }, []);
  return { countries, error };
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · PayLinko` : "PayLinko";
  }, [title]);
}
