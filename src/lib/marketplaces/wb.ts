import { browserChannelAvailable, browserFetch } from "./browser";
import { pickProxy } from "./http";
import { marketFetch } from "./http";
import { tlsChannelAvailable, tlsFetch } from "./tls";
import { BROWSER_HEADERS, type MarketplaceId, type Offer, type PriceLookup, type SearchOutcome } from "./types";

const MARKET: MarketplaceId = "wb";

const TIMEOUT_MS = 15000;

const WB_HOME = "https://www.wildberries.ru/";

const WB_ALL_FAIL =
  "WB отклонил все каналы. Варианты: повторить позже; если в открытом окне Chrome была проверка — решить её и повторить поиск; добавить резидентный прокси РФ (WB_PROXY_URL).";

interface WbProduct {
  id: number;
  name?: string;
  brand?: string;
  rating?: number;
  feedbacks?: number;
  salePriceU?: number;
  priceU?: number;
  siteSectionId?: string;
}

/** Хост CDN картинок WB: номер «корзины» зависит от vol артикула */
function wbBasketHost(vol: number): string {
  const ranges: Array<[number, number]> = [
    [0, 143], [144, 287], [288, 431], [432, 719], [720, 1079],
    [1080, 1439], [1440, 1919], [1920, 2519], [2520, 4319], [4320, 5279],
    [5280, 6239], [6240, 7199], [7200, 8159], [8160, 9119], [9120, 10079],
  ];
  for (let i = 0; i < ranges.length; i++) {
    if (vol >= ranges[i][0] && vol <= ranges[i][1]) {
      return `basket-${String(i + 1).padStart(2, "0")}`;
    }
  }
  return `basket-${String(Math.floor((vol - 10080) / 908) + 16).padStart(2, "0")}`;
}

function wbImage(id: number): string {
  const vol = Math.floor(id / 100000);
  const part = Math.floor(id / 1000);
  const host = wbBasketHost(vol);
  return `https://${host}.wbbasket.ru/vol${vol}/part${part}/images/c246x328/webp/${id}.webp`;
}

function toOffer(p: WbProduct): Offer | null {
  const sale = p.salePriceU ?? p.priceU;
  if (!p.id || typeof sale !== "number" || sale <= 0) return null;
  const oldPrice =
    typeof p.priceU === "number" && typeof p.salePriceU === "number" && p.priceU > p.salePriceU
      ? Math.round(p.priceU / 100)
      : null;
  return {
    marketplace: MARKET,
    externalId: String(p.id),
    name: (p.name ?? "").trim() || "Без названия",
    brand: p.brand?.trim() || null,
    price: Math.round(sale / 100),
    oldPrice,
    rating: typeof p.rating === "number" ? p.rating : null,
    reviews: typeof p.feedbacks === "number" ? p.feedbacks : null,
    imageUrl: wbImage(p.id),
    productUrl: `https://www.wildberries.ru/catalog/${p.id}/detail.aspx`,
  };
}

function productsOf(json: unknown): WbProduct[] {
  const j = json as { data?: { products?: WbProduct[] }; products?: WbProduct[] };
  return j.data?.products ?? j.products ?? [];
}

/** Разбор JSON-ответа поиска (общий для всех каналов) */
function searchOutcomeFromJson(text: string): SearchOutcome {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return {
      results: [],
      status: { marketplace: MARKET, state: "blocked", count: 0, message: "WB вернул страницу защиты вместо данных" },
    };
  }
  const offers = productsOf(json).map(toOffer).filter((o): o is Offer => o !== null);
  return {
    results: offers,
    status: {
      marketplace: MARKET,
      state: offers.length ? "ok" : "empty",
      count: offers.length,
      message: offers.length ? undefined : "Товары не найдены",
    },
  };
}

function priceOutcomeFromJson(text: string): PriceLookup {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { state: "blocked", message: "WB вернул страницу защиты вместо цены" };
  }
  const p = productsOf(json)[0];
  const sale = p?.salePriceU ?? p?.priceU;
  if (typeof sale !== "number" || sale <= 0) return { state: "empty", message: "Цена не найдена в ответе" };
  const oldPrice =
    typeof p?.priceU === "number" && typeof p?.salePriceU === "number" && p.priceU > p.salePriceU
      ? Math.round(p.priceU / 100)
      : null;
  return { state: "ok", price: Math.round(sale / 100), oldPrice };
}

async function wbGetJson(url: string): Promise<Response> {
  return marketFetch(url, {
    // заголовки как у Chrome: антибот WB проверяет Sec-Fetch-* и client hints
    headers: {
      ...BROWSER_HEADERS,
      "sec-ch-ua": '"Not/A)Brand";v="8", "Chromium";v="126", "Google Chrome";v="126"',
      "sec-ch-ua-mobile": "?0",
      "sec-ch-ua-platform": '"Windows"',
      "sec-fetch-dest": "empty",
      "sec-fetch-mode": "cors",
      "sec-fetch-site": "same-site",
      Accept: "application/json",
      Origin: WB_HOME,
      Referer: `${WB_HOME}`,
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
}

/** Канал 2: TLS-имитация Chrome (curl-cffi); null — канал не установлен */
function wbViaTls(url: string): Promise<{ status: number; body: string | null } | null> {
  return tlsFetch(url, pickProxy("wb"));
}

/** Канал 3: настоящий браузер; null — канал недоступен */
async function wbViaBrowser(url: string): Promise<{ status: number; body: string | null } | null> {
  if (!(await browserChannelAvailable())) return null;
  return browserFetch(WB_HOME, url);
}

type Channel = { name: string; run: (url: string) => Promise<{ status: number; body: string | null } | null> };
const SEARCH_CHANNELS: Channel[] = [
  { name: "TLS", run: wbViaTls },
  { name: "браузер", run: wbViaBrowser },
];

/**
 * Прогоняет запрос по каналам до первого успеха.
 * Возвращает outcome успеха/пустого результата, либо null — все каналы
 * либо недоступны, либо отклонены (в lastFail кладём последнее сообщение).
 */
async function runChannels(
  url: string,
  parse: (text: string) => SearchOutcome | PriceLookup,
): Promise<{ outcome: SearchOutcome | PriceLookup; channel: string } | { fail: string } | null> {
  let lastFail = "";
  for (const ch of SEARCH_CHANNELS) {
    const r = await ch.run(url).catch(() => null);
    if (!r) continue;
    if (r.status === 200 && r.body) {
      const out = parse(r.body);
      if ((out as SearchOutcome).status ?? (out as PriceLookup).state) {
        const blocked =
          (out as SearchOutcome).status?.state === "blocked" || (out as PriceLookup).state === "blocked";
        if (!blocked) return { outcome: out, channel: ch.name };
        lastFail = `${ch.name}: ${(out as SearchOutcome).status?.message ?? (out as PriceLookup).message}`;
      }
    } else if (r.status !== 0) {
      lastFail = `${ch.name}: HTTP ${r.status}`;
    }
  }
  return lastFail ? { fail: lastFail } : null;
}

export async function searchWB(query: string): Promise<SearchOutcome> {
  const url = `https://search.wb.ru/exactmatch/ru/common/v5/search?appType=1&curr=rub&dest=-1257786&query=${encodeURIComponent(
    query,
  )}&resultset=catalog&limit=60`;
  try {
    // канал 1: прямой запрос (быстрый, работает с «чистого» домашнего IP)
    const res = await wbGetJson(url);
    if (res.status === 403 || res.status === 429 || res.status === 412) {
      const via = await runChannels(url, searchOutcomeFromJson);
      if (via && "outcome" in via) return via.outcome as SearchOutcome;
      if (via && "fail" in via) {
        return {
          results: [],
          status: { marketplace: MARKET, state: "blocked", count: 0, message: `WB заблокировал запрос. ${via.fail}` },
        };
      }
      return {
        results: [],
        status: {
          marketplace: MARKET,
          state: "blocked",
          count: 0,
          message:
            "WB отклонил прямой запрос. Каналы обхода не установлены: npm i curl-cffi playwright && npx playwright install chromium",
        },
      };
    }
    if (!res.ok) {
      return { results: [], status: { marketplace: MARKET, state: "error", count: 0, message: `HTTP ${res.status}` } };
    }
    return searchOutcomeFromJson(await res.text());
  } catch (e) {
    // прямой запрос упал по сети — пробуем каналы
    const via = await runChannels(url, searchOutcomeFromJson);
    if (via && "outcome" in via) return via.outcome as SearchOutcome;
    const msg = e instanceof Error && e.name === "TimeoutError" ? "Таймаут запроса" : "Ошибка сети";
    return { results: [], status: { marketplace: MARKET, state: "error", count: 0, message: via && "fail" in via ? via.fail : msg } };
  }
}

/** Текущая цена конкретного артикула (для обновления избранного) */
export async function fetchPriceWB(externalId: string): Promise<PriceLookup> {
  const url = `https://card.wb.ru/cards/v2/detail?appType=1&curr=rub&dest=-1257786&spp=30&nm=${encodeURIComponent(externalId)}`;
  try {
    const res = await wbGetJson(url);
    if (res.status === 403 || res.status === 429 || res.status === 412) {
      const via = await runChannels(url, priceOutcomeFromJson);
      if (via && "outcome" in via) return via.outcome as PriceLookup;
      if (via && "fail" in via) return { state: "blocked", message: `WB заблокировал запрос. ${via.fail}` };
      return { state: "blocked", message: "WB заблокировал запрос (установите каналы обхода)" };
    }
    if (!res.ok) return { state: "error", message: `HTTP ${res.status}` };
    return priceOutcomeFromJson(await res.text());
  } catch (e) {
    const via = await runChannels(url, priceOutcomeFromJson);
    if (via && "outcome" in via) return via.outcome as PriceLookup;
    const msg = e instanceof Error && e.name === "TimeoutError" ? "Таймаут запроса" : "Ошибка сети";
    return { state: "error", message: via && "fail" in via ? via.fail : msg };
  }
}
