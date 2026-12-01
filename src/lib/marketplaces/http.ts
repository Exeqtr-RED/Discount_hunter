import { ProxyAgent, fetch as undiciFetch } from "undici";

/**
 * Маршрутизация запросов к маркетплейсам через прокси.
 *
 * WB и Ozon блокируют запросы с IP дата-центров (особенно зарубежных).
 * Обход: резидентный прокси с российским гео. Настраивается переменными
 * окружения в .env.local:
 *
 *   WB_PROXY_URL   — прокси для Wildberries
 *   OZON_PROXY_URL — прокси для Ozon
 *   MP_PROXY_URL   — прокси для всех площадок (если индивидуальный не задан)
 *
 * Можно указать СПИСОК через запятую — запросы будут ходить по очереди
 * (ротация), как у настоящих пользователей с разных адресов:
 *   WB_PROXY_URL=http://user:pass@host1:port,http://user:pass@host2:port
 *
 * Формат: http://логин:пароль@хост:порт  (HTTP/HTTPS-прокси; SOCKS5 нужно
 * либо конвертировать провайдером в HTTP, либо использовать http-порт из тарифа)
 */

const agentCache = new Map<string, ProxyAgent>();

function agentFor(proxyUrl: string): ProxyAgent {
  let agent = agentCache.get(proxyUrl);
  if (!agent) {
    agent = new ProxyAgent({
      uri: proxyUrl,
      requestTls: { rejectUnauthorized: false },
    });
    agentCache.set(proxyUrl, agent);
  }
  return agent;
}

// ротация по кругу внутри списка прокси (идея proxyPool из Discount_hunter)
const rrCounters = { wb: 0, ozon: 0, mp: 0 };

function pickFromList(list: string | undefined, key: keyof typeof rrCounters): string | undefined {
  const arr = (list ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!arr.length) return undefined;
  return arr[rrCounters[key]++ % arr.length];
}

/** Прокси для прямых fetch-запросов: WB_PROXY_URL / OZON_PROXY_URL / MP_PROXY_URL */
export function pickProxy(market: "wb" | "ozon"): string | undefined {
  const individual =
    market === "wb" ? process.env.WB_PROXY_URL : process.env.OZON_PROXY_URL;
  const own = pickFromList(individual, market);
  if (own) return own;
  return pickFromList(process.env.MP_PROXY_URL, "mp");
}

function proxyFor(url: string): string | undefined {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return undefined;
  }
  const isWb = /(^|\.)(wb\.ru|wildberries\.ru|wbbasket\.ru)$/i.test(host);
  const isOzon = /(^|\.)ozon\.ru$/i.test(host);

  if (isWb) return pickProxy("wb");
  if (isOzon) return pickProxy("ozon");
  return undefined;
}

/** fetch с автоматическим выбором прокси по домену; без прокси — прямой запрос */
export async function marketFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const proxy = proxyFor(url);
  if (!proxy) return fetch(url, init);

  // undici не реализует http-кэш: опцию cache убираем, no-store и так его поведение по умолчанию
  const { cache: _cache, ...rest } = init;
  const res = await undiciFetch(url, {
    ...rest,
    dispatcher: agentFor(proxy),
  } as Parameters<typeof undiciFetch>[1]);
  return res as unknown as Response;
}
