import { browserChannelAvailable, browserFetch } from "./browser";
import { cdpFetch } from "./cdp";
import { pickProxy, marketFetch } from "./http";
import { tlsChannelAvailable, tlsFetch } from "./tls";
import { BROWSER_HEADERS, type MarketplaceId, type Offer, type PriceLookup, type SearchOutcome } from "./types";

const MARKET: MarketplaceId = "ozon";
const TIMEOUT_MS = 15000;

const OZON_HOME = "https://www.ozon.ru/";
/** Ozon после загрузки страницы долгое время «дожимает» антибот-проверку */
const OZON_SETTLE_MS = 4000;

const OZON_NOT_INSTALLED =
  "Ozon отклонил прямой запрос (антибот). Каналы обхода не установлены: npm i curl-cffi playwright && npx playwright install chromium";

const OZON_ALL_FAIL =
  "Ozon отклонил все каналы. Варианты: решить проверку в открывшемся окне Chrome и повторить поиск; запустить свой Chrome с портом отладки (см. README); добавить мобильный прокси РФ (OZON_PROXY_URL).";

/**
 * Ozon защищён антиботом и закрытого публичного API поиска не имеет.
 * Цепочка каналов: TLS-имитация Chrome → настоящий браузер (Playwright) →
 * ваш собственный Chrome по CDP → честный статус «заблокировано».
 */

function composerUrl(path: string): string {
  return `https://www.ozon.ru/api/composer-api.bx/page/json/v2?url=${encodeURIComponent(path)}`;
}

function parseRubFromText(text: string): number | null {
  const digits = text.replace(/[\s\u00a0\u2009]/g, "").match(/\d+/);
  if (!digits) return null;
  const value = Number(digits[0]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseOzonItems(widgetJson: string): Offer[] {
  const data = JSON.parse(widgetJson) as any;
  const items: any[] = data?.items ?? [];
  const out: Offer[] = [];
  for (const item of items) {
    let externalId = item.skuId ? String(item.skuId) : null;
    let link: string | null = item.link ?? item.action?.link ?? null;
    if (!externalId && typeof link === "string") {
      const m = link.match(/(\d{6,})\/?$/);
      if (m) externalId = m[1];
    }
    if (!externalId) continue;

    let name: string | null = null;
    let price: number | null = null;
    let oldPrice: number | null = null;
    let image: string | null = null;

    for (const st of item.mainState ?? []) {
      for (const atom of st.atom ?? []) {
        if (atom.type === "textAtom" && atom.id === "name") {
          name = atom.textAtom?.text ?? null;
        } else if (atom.type === "priceV2") {
          const arr = atom.priceV2?.price ?? [];
          const values = arr
            .map((p: any) => p.text)
            .filter((t: unknown): t is string => typeof t === "string")
            .map((t: string) => parseRubFromText(t))
            .filter((v: number | null): v is number => v !== null);
          if (values.length > 0) price = values[0];
          if (values.length > 1) oldPrice = Math.max(...values);
        } else if (atom.type === "imageAtom") {
          const l = atom.imageAtom?.link;
          if (typeof l === "string") image = l.startsWith("//") ? `https:${l}` : l;
        }
      }
    }
    const tileImage = item.tileImage?.link ?? item.images?.[0]?.link;
    if (!image && typeof tileImage === "string") image = tileImage.startsWith("//") ? `https:${tileImage}` : tileImage;

    if (!name || price === null) continue;
    out.push({
      marketplace: MARKET,
      externalId,
      name,
      brand: null,
      price,
      oldPrice: oldPrice !== null && oldPrice > price ? oldPrice : null,
      rating: null,
      reviews: null,
      imageUrl: image,
      productUrl: `https://www.ozon.ru/product/${externalId}`,
    });
  }
  return out;
}

function blockedStatus(message: string): SearchOutcome {
  return {
    results: [],
    status: { marketplace: MARKET, state: "blocked", count: 0, message },
  };
}

/** Разбор ответа composer-API; null — пришла не структура витрины (защита/ошибка) */
function searchOutcomeFromJson(text: string): SearchOutcome | null {
  let json: { widgetStates?: Record<string, string> };
  try {
    json = JSON.parse(text) as { widgetStates?: Record<string, string> };
  } catch {
    return null;
  }
  const widgets = json.widgetStates ?? {};
  const key = Object.keys(widgets).find((k) => k.startsWith("searchResultsV2"));
  if (!key) return null;
  const offers = parseOzonItems(widgets[key]);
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

async function ozonGetJson(url: string): Promise<Response> {
  return marketFetch(url, {
    headers: { ...BROWSER_HEADERS, Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "manual",
    cache: "no-store",
  });
}

/** Канал 1: TLS-имитация Chrome (curl-cffi); null — канал не установлен */
function ozonViaTls(url: string): Promise<{ status: number; body: string | null } | null> {
  return tlsFetch(url, pickProxy("ozon"), { Origin: OZON_HOME, Referer: `${OZON_HOME}` });
}

/** Канал 2: настоящий браузер (Playwright); null — канал недоступен */
async function ozonViaBrowser(url: string): Promise<{ status: number; body: string | null } | null> {
  if (!(await browserChannelAvailable())) return null;
  return browserFetch(OZON_HOME, url, OZON_SETTLE_MS);
}

/** Канал 3: ваш собственный Chrome через CDP; null — недоступен */
function ozonViaCdp(url: string): Promise<{ status: number; body: string | null } | null> {
  return cdpFetch(OZON_HOME, url);
}

interface Channel {
  name: string;
  run: (url: string) => Promise<{ status: number; body: string | null } | null>;
}

const OZON_CHANNELS: Channel[] = [
  { name: "TLS", run: ozonViaTls },
  { name: "браузер", run: ozonViaBrowser },
  { name: "CDP", run: ozonViaCdp },
];

/** Прогон по каналам; возвращает текст ответа первого канала с HTTP 200 */
async function ozonChannelBody(url: string): Promise<{ body: string; channel: string } | { fail: string } | null> {
  let lastFail = "";
  for (const ch of OZON_CHANNELS) {
    const r = await ch.run(url).catch(() => null);
    if (!r) continue;
    if (r.status === 200 && r.body) return { body: r.body, channel: ch.name };
    if (r.status !== 0) lastFail = `${ch.name}: HTTP ${r.status}`;
    else lastFail = `${ch.name}: нет ответа`;
  }
  return lastFail ? { fail: lastFail } : null;
}

export async function searchOzon(query: string): Promise<SearchOutcome> {
  const url = composerUrl(`/search/?text=${encodeURIComponent(query)}&sorting=price_asc`);

  const via = await ozonChannelBody(url);
  if (via && "body" in via) {
    const out = searchOutcomeFromJson(via.body);
    if (out) return out;
    return blockedStatus("Ozon показал страницу защиты даже после пропуска. Повторите поиск через 10–15 секунд.");
  }
  if (via && "fail" in via) return blockedStatus(`Ozon заблокировал запрос (${via.fail}). ${OZON_ALL_FAIL}`);

  // ни один канал не установлен — честная попытка прямым запросом
  try {
    const res = await ozonGetJson(url);
    if (res.status === 403 || res.status === 429 || res.status === 404 || res.status >= 300) {
      return blockedStatus(OZON_NOT_INSTALLED);
    }
    const out = searchOutcomeFromJson(await res.text());
    if (out) return out;
    return blockedStatus(OZON_NOT_INSTALLED);
  } catch {
    return blockedStatus(OZON_NOT_INSTALLED);
  }
}

function extractPriceFromWidgets(text: string): PriceLookup | null {
  let widgets: Record<string, string>;
  try {
    const json = JSON.parse(text) as { widgetStates?: Record<string, string> };
    widgets = json.widgetStates ?? {};
  } catch {
    return { state: "blocked", message: "Ozon вернул страницу защиты вместо цены" };
  }
  // ищем любой виджет с ценой
  for (const raw of Object.values(widgets)) {
    const matches = raw.match(/"price":"([\d\s\u00a0\u2009]+ ₽)"/) ?? raw.match(/"text":"([\d\s\u00a0\u2009]+ ₽)"/);
    if (matches) {
      const price = parseRubFromText(matches[1]);
      if (price) return { state: "ok", price, oldPrice: null };
    }
  }
  return null;
}

export async function fetchPriceOzon(productUrl: string): Promise<PriceLookup> {
  const m = productUrl.match(/\/product\/[^?]*?(\d{6,})\/?/);
  const path = m ? `/product/${m[1]}` : null;
  if (!path) return { state: "error", message: "Не удалось определить артикул Ozon" };
  const url = composerUrl(path);

  const via = await ozonChannelBody(url);
  if (via && "body" in via) {
    const price = extractPriceFromWidgets(via.body);
    if (price) return price;
    return { state: "empty", message: "Цена не найдена в ответе Ozon" };
  }
  if (via && "fail" in via) return { state: "blocked", message: `Ozon заблокировал запрос (${via.fail}). ${OZON_ALL_FAIL}` };

  // ни один канал не установлен — честная попытка прямым запросом
  try {
    const res = await ozonGetJson(url);
    if (res.status !== 200) return { state: "blocked", message: "Ozon блокирует запросы к карточке" };
    const price = extractPriceFromWidgets(await res.text());
    if (price) return price;
    return { state: "empty", message: "Цена не найдена в ответе Ozon" };
  } catch {
    return { state: "blocked", message: "Ozon блокирует запросы к карточке" };
  }
}
