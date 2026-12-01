export type MarketplaceId = "wb" | "ozon" | "yam";

export interface Offer {
  marketplace: MarketplaceId;
  externalId: string;
  name: string;
  brand: string | null;
  price: number;
  oldPrice: number | null;
  rating: number | null;
  reviews: number | null;
  imageUrl: string | null;
  productUrl: string;
}

export type SourceState = "ok" | "empty" | "blocked" | "error";

export interface SourceStatus {
  marketplace: MarketplaceId;
  state: SourceState;
  count: number;
  message?: string;
}

export interface SearchResponse {
  query: string;
  results: Offer[];
  sources: SourceStatus[];
  updatedAt: string;
  cached: boolean;
  error?: string;
}

export interface PointDto {
  day: string;
  price: number;
}

export interface FavoriteDto {
  id: string;
  marketplace: MarketplaceId;
  externalId: string;
  query: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  productUrl: string;
  createdAt: string;
  points: PointDto[];
  currentPrice: number | null;
  prevPrice: number | null;
  minPrice: number | null;
  maxPrice: number | null;
  firstPrice: number | null;
  hasTodayPoint: boolean;
}

export interface FavoritesResponse {
  favorites: FavoriteDto[];
  refresh: Array<{ favoriteId: string; state: SourceState; price?: number; message?: string }> | null;
  error?: string;
}

export function formatRub(value: number): string {
  return `${value.toLocaleString("ru-RU")} ₽`;
}

export function formatDayShort(day: string): string {
  const [y, m, d] = day.split("-");
  return y ? `${d}.${m}` : day;
}

export function formatDayFull(day: string): string {
  const [y, m, d] = day.split("-");
  return y ? `${d}.${m}.${y}` : day;
}
