export type MarketplaceId = "wb" | "ozon" | "yam";

export const MARKETPLACE_NAMES: Record<MarketplaceId, string> = {
  wb: "Wildberries",
  ozon: "Ozon",
  yam: "Яндекс Маркет",
};

export interface Offer {
  marketplace: MarketplaceId;
  externalId: string;
  name: string;
  brand: string | null;
  price: number; // ₽
  oldPrice: number | null;
  rating: number | null;
  reviews: number | null;
  imageUrl: string | null;
  productUrl: string;
}

/** Состояние источника после запроса */
export type SourceState = "ok" | "empty" | "blocked" | "error";

export interface SourceStatus {
  marketplace: MarketplaceId;
  state: SourceState;
  count: number;
  message?: string;
}

export interface SearchOutcome {
  results: Offer[];
  status: SourceStatus;
}

/** Результат получения текущей цены конкретного товара */
export interface PriceLookup {
  state: SourceState;
  price?: number;
  oldPrice?: number | null;
  message?: string;
}

export const BROWSER_HEADERS: Record<string, string> = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
  "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.5",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7",
};
