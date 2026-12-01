import { BROWSER_HEADERS, type MarketplaceId, type Offer, type PriceLookup, type SearchOutcome } from "./types";

const MARKET: MarketplaceId = "yam";
const TIMEOUT_MS = 20000;

/**
 * Яндекс Маркет отдаёт серверный HTML с JSON-состоянием (JsonLd) —
 * список товаров schema.org с названием, ценой, рейтингом и ссылкой.
 * Извлекаем JSON-объект сбалансированным проходом по скобкам.
 */
function extractJsonObject(text: string, startIndex: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return text.slice(startIndex, i + 1);
    }
  }
  return null;
}

/** Найти в HTML JSON с данными товаров (блок JsonLd) */
export function extractLdJson(html: string): unknown[] {
  const out: unknown[] = [];
  const marker = "@marketfront/JsonLd";
  let from = 0;
  while (true) {
    const p = html.indexOf(marker, from);
    if (p === -1) break;
    const objStart = html.indexOf("{", p + marker.length);
    if (objStart === -1) break;
    const raw = extractJsonObject(html, objStart);
    from = objStart + 1;
    if (!raw) continue;
    try {
      out.push(JSON.parse(raw));
    } catch {
      continue;
    }
  }
  return out;
}

function toAbsUrl(u: unknown): string | null {
  if (typeof u !== "string" || !u) return null;
  if (u.startsWith("//")) return `https:${u}`;
  if (u.startsWith("/")) return `https://market.yandex.ru${u}`;
  if (u.startsWith("http")) return u;
  return null;
}

 
function nodeToOffer(node: any): Offer | null {
  const externalId = String(node.sku ?? node.productId ?? node.id ?? "");
  const priceRaw = node.price ?? node.offers?.price ?? node.offers?.priceValue;
  const price = typeof priceRaw === "object" ? priceRaw?.value : priceRaw;
  if (!externalId || typeof price !== "number" || price <= 0) return null;
  const name = String(node.name ?? node.offerName ?? "").trim();
  if (!name) return null;
  const imageRaw = node.image ?? node.img;
  const imageUrl = toAbsUrl(Array.isArray(imageRaw) ? imageRaw[0] : imageRaw);
  const url = toAbsUrl(node.url ?? node.link) ?? `https://market.yandex.ru/card/${externalId}`;
  const ratingRaw = node.rating ?? node.aggregateRating?.ratingValue;
  const reviewsRaw = node.ratingCount ?? node.reviewCount ?? node.aggregateRating?.ratingCount ?? node.feedbacks;
  const oldRaw = node.oldPrice ?? node.offers?.oldPrice;
  return {
    marketplace: MARKET,
    externalId,
    name,
    brand: typeof node.brand === "string" && node.brand.trim() ? node.brand.trim() : null,
    price: Math.round(price),
    oldPrice: typeof oldRaw === "number" && oldRaw > price ? Math.round(oldRaw) : null,
    rating: typeof ratingRaw === "number" ? ratingRaw : null,
    reviews: typeof reviewsRaw === "number" ? Math.round(reviewsRaw) : null,
    imageUrl,
    productUrl: url,
  };
}
 

async function yamGetHtml(url: string): Promise<Response> {
  return fetch(url, {
    headers: { ...BROWSER_HEADERS },
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "follow",
    cache: "no-store",
  });
}

function mapHttpError(res: Response): string | undefined {
  if (res.status === 403 || res.status === 429 || res.status === 412) {
    return "Яндекс Маркет показал антибот-проверку. Повторите позже или используйте домашний IP.";
  }
  if (!res.ok) return `HTTP ${res.status}`;
  return undefined;
}

export async function searchYAM(query: string): Promise<SearchOutcome> {
  try {
    const res = await yamGetHtml(`https://market.yandex.ru/search?text=${encodeURIComponent(query)}`);
    const err = mapHttpError(res);
    if (err) {
      return {
        results: [],
        status: { marketplace: MARKET, state: res.status === 403 || res.status === 429 ? "blocked" : "error", count: 0, message: err },
      };
    }
    const html = await res.text();
    const ldBlocks = extractLdJson(html);
    if (ldBlocks.length === 0) {
      return {
        results: [],
        status: { marketplace: MARKET, state: "error", count: 0, message: "Не удалось разобрать данные страницы" },
      };
    }
    const offers = dedupeOffers(ldBlocks.flatMap((ld) => collectOffers(ld)));
    return {
      results: offers,
      status: {
        marketplace: MARKET,
        state: offers.length ? "ok" : "empty",
        count: offers.length,
        message: offers.length ? undefined : "Товары не найдены",
      },
    };
  } catch (e) {
    const msg = e instanceof Error && e.name === "TimeoutError" ? "Таймаут запроса" : "Ошибка сети";
    return { results: [], status: { marketplace: MARKET, state: "error", count: 0, message: msg } };
  }
}

/**
 * Текущая цена товара ЯМ: карточки redirectят на капчу, поэтому
 * ищем sku повторным поиском: сначала по полному названию (стабильно
 * находит нужную карточку), затем — по исходному запросу.
 */
export async function fetchPriceYAM(name: string, query: string, externalId: string): Promise<PriceLookup> {
  const attempts = [name, ...(query && query !== name ? [query] : [])];
  let lastStatus: PriceLookup | null = null;
  for (const attempt of attempts) {
    const outcome = await searchYAM(attempt);
    if (outcome.status.state === "blocked" || outcome.status.state === "error") {
      lastStatus = { state: outcome.status.state, message: outcome.status.message };
      continue;
    }
    const found = outcome.results.find((o) => o.externalId === externalId);
    if (found) return { state: "ok", price: found.price, oldPrice: found.oldPrice };
    lastStatus = { state: "empty", message: "Товар не найден в текущей выдаче поиска" };
  }
  return lastStatus ?? { state: "empty", message: "Товар не найден в текущей выдаче поиска" };
}

 
export function collectOffers(ld: any): Offer[] {
  const out: Offer[] = [];
  const visit = (node: any, depth: number) => {
    if (!node || typeof node !== "object" || depth > 8) return;
    if (Array.isArray(node)) {
      node.forEach((n) => visit(n, depth + 1));
      return;
    }
    const offer = nodeToOffer(node);
    if (offer) out.push(offer);
    for (const key of Object.keys(node)) visit(node[key], depth + 1);
  };
  visit(ld, 0);
  return out;
}
 

function dedupeOffers(offers: Offer[]): Offer[] {
  const map = new Map<string, Offer>();
  for (const o of offers) if (!map.has(o.externalId)) map.set(o.externalId, o);
  return [...map.values()];
}
