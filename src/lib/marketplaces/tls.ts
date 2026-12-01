import path from "node:path";

/**
 * Канал 2: HTTP-запросы с подделкой TLS-отпечатка браузера (curl-cffi).
 *
 * Антиботы различают клиентов по TLS-отпечатку (JA3): у Node fetch он
 * «серверный», и запрос отклоняется даже с домашнего IP. curl-cffi исполняет
 * настоящий libcurl с отпечатком Chrome — сайт видит «настоящий браузер»
 * ещё на этапе TLS-рукопожатия, без запуска окна браузера.
 *
 * Канал опционален: если curl-cffi не установлен, возвращается null.
 * Установка: npm i curl-cffi
 */

const IMPERSONATE = "chrome136" as const;
const TIMEOUT_MS = 20_000;

export interface TlsChannelResult {
  status: number;
  body: string | null;
}

const g = globalThis as any;
g.__mpCurlCffi ??= undefined;

async function loadCurlCffi(): Promise<any | null> {
  if (g.__mpCurlCffi !== undefined) return g.__mpCurlCffi;
  try {
    const { createRequire } = await import("node:module");
    const req = createRequire(path.join(process.cwd(), "package.json"));
    g.__mpCurlCffi = req("curl-cffi");
  } catch {
    try {
      const specifier = "curl-cffi";
      const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ specifier)) as any;
      g.__mpCurlCffi = mod.default ?? mod;
    } catch {
      g.__mpCurlCffi = null;
    }
  }
  return g.__mpCurlCffi;
}

/** Установлен ли канал TLS-имитации */
export async function tlsChannelAvailable(): Promise<boolean> {
  return (await loadCurlCffi()) !== null;
}

/**
 * GET-запрос с отпечатком Chrome. Возвращает null, если curl-cffi
 * недоступен (канал не установлен).
 */
export async function tlsFetch(
  url: string,
  proxy?: string,
  headers: Record<string, string> = {},
): Promise<TlsChannelResult | null> {
  const cc = await loadCurlCffi();
  if (!cc) return null;
  const reqImpl = cc.req ?? cc;
  // нативная библиотека изредка сбоит внутри сервера — вторая попытка лечит
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await reqImpl.request({
        method: "GET",
        url,
        impersonate: IMPERSONATE,
        timeout: TIMEOUT_MS,
        headers: {
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "ru-RU,ru;q=0.9",
          ...headers,
        },
        ...(proxy ? { proxy } : {}),
      });
      const status = r?.status ?? 0;
      if (status) {
        const body = r?.dataRaw ? Buffer.from(r.dataRaw).toString() : null;
        return { status, body };
      }
    } catch {
      /* повторяем */
    }
    await new Promise((res) => setTimeout(res, 300 * (attempt + 1)));
  }
  return { status: 0, body: null };
}
