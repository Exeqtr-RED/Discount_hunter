import { NextRequest, NextResponse } from "next/server";
import { searchAllMarkets, type MarketplaceId } from "@/lib/marketplaces";

/** Кэш поисковой выдачи в памяти: снижает нагрузку на площадки */
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX = 100;
const cache = new Map<string, { ts: number; payload: unknown }>();

function cacheGet(key: string): unknown | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.payload;
}

function cacheSet(key: string, payload: unknown): void {
  if (cache.size >= CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest) cache.delete(oldest);
  }
  cache.set(key, { ts: Date.now(), payload });
}

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const marketsParam = req.nextUrl.searchParams.get("markets");
  if (!q) return NextResponse.json({ error: "Укажите поисковый запрос" }, { status: 400 });
  if (q.length > 120) return NextResponse.json({ error: "Слишком длинный запрос" }, { status: 400 });

  let markets: MarketplaceId[] = ["wb", "ozon", "yam"];
  if (marketsParam) {
    const allowed: MarketplaceId[] = ["wb", "ozon", "yam"];
    const parsed = marketsParam.split(",").filter((m): m is MarketplaceId => allowed.includes(m as MarketplaceId));
    if (parsed.length) markets = parsed;
  }

  const cacheKey = `${q.toLowerCase()}|${markets.join(",")}`;
  const cached = cacheGet(cacheKey);
  if (cached) {
    return NextResponse.json({ ...(cached as object), cached: true });
  }

  const { results, sources } = await searchAllMarkets(q, markets);
  const payload = {
    query: q,
    results,
    sources,
    updatedAt: new Date().toISOString(),
  };
  cacheSet(cacheKey, payload);
  return NextResponse.json({ ...payload, cached: false });
}
