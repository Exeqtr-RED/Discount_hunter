import { db } from "@/lib/db";
import { fetchCurrentPrice, todayMoscow, type MarketplaceId, type SourceState } from "@/lib/marketplaces";

export interface RefreshReportItem {
  favoriteId: string;
  state: SourceState;
  price?: number;
  message?: string;
}

/** Последовательный запуск асинхронных задач с ограничением параллелизма */
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      out[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return out;
}

/**
 * Обновляет цены всех избранных товаров и записывает дневную точку истории.
 * Точка за день одна: если она уже есть — сохраняем минимум за сутки.
 */
export async function refreshAllFavorites(): Promise<RefreshReportItem[]> {
  const favorites = await db.favorite.findMany();
  const day = todayMoscow();

  const reports = await mapWithConcurrency(favorites, 4, async (fav) => {
    try {
      const lookup = await fetchCurrentPrice(
        fav.marketplace as MarketplaceId,
        fav.externalId,
        fav.productUrl,
        fav.name,
        fav.query,
      );
      if (lookup.state === "ok" && typeof lookup.price === "number" && lookup.price > 0) {
        const existing = await db.pricePoint.findUnique({
          where: { favoriteId_day: { favoriteId: fav.id, day } },
        });
        if (existing) {
          if (lookup.price < existing.price) {
            await db.pricePoint.update({ where: { id: existing.id }, data: { price: lookup.price } });
          }
        } else {
          await db.pricePoint.create({
            data: { favoriteId: fav.id, day, price: lookup.price },
          });
        }
      }
      return {
        favoriteId: fav.id,
        state: lookup.state,
        price: lookup.price,
        message: lookup.message,
      } satisfies RefreshReportItem;
    } catch (e) {
      return {
        favoriteId: fav.id,
        state: "error" as SourceState,
        message: e instanceof Error ? e.message : "Ошибка обновления",
      } satisfies RefreshReportItem;
    }
  });

  return reports;
}

/** Формат точки истории для клиента */
export interface PointDto {
  day: string;
  price: number;
}

export interface FavoriteDto {
  id: string;
  marketplace: string;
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

/** Превращает запись БД в DTO для клиента: цены по дням + сводные значения */
export function toFavoriteDto(fav: {
  id: string;
  marketplace: string;
  externalId: string;
  query: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
  productUrl: string;
  createdAt: Date;
  points: Array<{ day: string; price: number }>;
}): FavoriteDto {
  const sorted = [...fav.points].sort((a, b) => (a.day < b.day ? -1 : 1));
  const prices = sorted.map((p) => p.price);
  const today = todayMoscow();
  return {
    id: fav.id,
    marketplace: fav.marketplace,
    externalId: fav.externalId,
    query: fav.query,
    name: fav.name,
    brand: fav.brand,
    imageUrl: fav.imageUrl,
    productUrl: fav.productUrl,
    createdAt: fav.createdAt.toISOString(),
    points: sorted.map((p) => ({ day: p.day, price: p.price })),
    currentPrice: prices.length ? prices[prices.length - 1] : null,
    prevPrice: prices.length >= 2 ? prices[prices.length - 2] : null,
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    firstPrice: prices.length ? prices[0] : null,
    hasTodayPoint: sorted.length > 0 && sorted[sorted.length - 1].day === today,
  };
}
