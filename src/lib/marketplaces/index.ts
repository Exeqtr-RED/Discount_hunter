import { fetchPriceOzon, searchOzon } from "./ozon";
import { fetchPriceWB, searchWB } from "./wb";
import { fetchPriceYAM, searchYAM } from "./yam";
import type { MarketplaceId, Offer, PriceLookup, SearchOutcome, SourceStatus } from "./types";

export * from "./types";

/** Поиск по трём маркетплейсам параллельно; каждый источник отчитывается своим статусом */
export async function searchAllMarkets(
  query: string,
  markets: MarketplaceId[] = ["wb", "ozon", "yam"],
): Promise<{ results: Offer[]; sources: SourceStatus[] }> {
  const tasks: Array<{ market: MarketplaceId; run: () => Promise<SearchOutcome> }> = [];
  if (markets.includes("wb")) tasks.push({ market: "wb", run: () => searchWB(query) });
  if (markets.includes("ozon")) tasks.push({ market: "ozon", run: () => searchOzon(query) });
  if (markets.includes("yam")) tasks.push({ market: "yam", run: () => searchYAM(query) });

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  const results: Offer[] = [];
  const sources: SourceStatus[] = [];

  settled.forEach((outcome, i) => {
    const market = tasks[i].market;
    if (outcome.status === "fulfilled") {
      results.push(...outcome.value.results);
      sources.push(outcome.value.status);
    } else {
      sources.push({
        marketplace: market,
        state: "error",
        count: 0,
        message: outcome.reason instanceof Error ? outcome.reason.message : "Неизвестная ошибка",
      });
    }
  });

  return { results, sources };
}

/** Текущая цена по конкретному предложению (для суточной динамики) */
export async function fetchCurrentPrice(
  market: MarketplaceId,
  externalId: string,
  productUrl: string,
  name: string,
  query: string,
): Promise<PriceLookup> {
  switch (market) {
    case "wb":
      return fetchPriceWB(externalId);
    case "yam":
      return fetchPriceYAM(name, query, externalId);
    case "ozon":
      return fetchPriceOzon(productUrl);
  }
}

/** Текущая дата по МСК в формате YYYY-MM-DD (точка истории — одна на сутки) */
export function todayMoscow(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Moscow" });
}

export function formatRub(value: number): string {
  return `${value.toLocaleString("ru-RU")} ₽`;
}
