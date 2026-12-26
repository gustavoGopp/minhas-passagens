import type { PriceProviderId } from "../types";
import { serpapi } from "./serpapi";
import { travelpayouts } from "./travelpayouts";
import type { PriceProvider } from "./types";

export type {
  PriceProvider,
  PriceSearch,
  SearchResult,
  FetchLike,
  OpiniaoDoGoogle,
  KeyCheck,
} from "./types";
export { ProviderAuthError } from "./types";

/** Adaptador plugável: Travelpayouts é o padrão; SerpApi é opcional (BYOK). */
export function getProvider(id: PriceProviderId): PriceProvider {
  switch (id) {
    case "serpapi":
      return serpapi();
    default:
      return travelpayouts();
  }
}

export { serpapi, travelpayouts };
