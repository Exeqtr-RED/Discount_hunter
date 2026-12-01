import path from "node:path";

/**
 * Канал 3: запросы через ВАШ настоящий Chrome, запущенный с портом отладки
 * (Chrome DevTools Protocol). У такого браузера самый честный отпечаток:
 * настоящий профиль, расширения, история — антиботу не к чему придраться.
 *
 * Как запустить Chrome с отладочным портом (Windows, cmd или PowerShell):
 *   "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir=%TEMP%\chrome-debug
 * (С Chrome 136+ отладочный порт требует отдельный --user-data-dir.)
 *
 * Порт задаётся переменной BROWSER_CDP_URL (по умолчанию http://127.0.0.1:9222).
 * Канал опционален: если Chrome с портом не запущен — возвращается null.
 * Установка пакета: npm i chrome-remote-interface
 */

const NAV_TIMEOUT_MS = 12_000;
const FETCH_TIMEOUT_MS = 20_000;

export interface CdpChannelResult {
  status: number;
  body: string | null;
}

const g = globalThis as any;
g.__mpCri ??= undefined;

async function loadCri(): Promise<any | null> {
  if (g.__mpCri !== undefined) return g.__mpCri;
  try {
    const { createRequire } = await import("node:module");
    const req = createRequire(path.join(process.cwd(), "package.json"));
    g.__mpCri = req("chrome-remote-interface");
  } catch {
    try {
      const specifier = "chrome-remote-interface";
      const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ specifier)) as any;
      g.__mpCri = mod.default ?? mod;
    } catch {
      g.__mpCri = null;
    }
  }
  return g.__mpCri;
}

function cdpHostPort(): { host: string; port: number } {
  const raw = process.env.BROWSER_CDP_URL || process.env.OZON_CDP_URL || "http://127.0.0.1:9222";
  try {
    const u = new URL(raw);
    return { host: u.hostname, port: Number(u.port) || 9222 };
  } catch {
    return { host: "127.0.0.1", port: 9222 };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Открывает новую вкладку в настоящем Chrome пользователя, загружает startUrl,
 * затем выполняет fetch(apiUrl) из контекста этой вкладки.
 * Возвращает null, если Chrome с отладочным портом недоступен.
 */
export async function cdpFetch(startUrl: string, apiUrl: string): Promise<CdpChannelResult | null> {
  const CDP = await loadCri();
  if (!CDP) return null;
  const { host, port } = cdpHostPort();

  let client: any = null;
  let createdTab: any = null;
  try {
    // Chrome недоступен → канал выключен (быстрая проверка 2 сек)
    const targets = (await Promise.race([CDP.List({ host, port }), sleep(2000).then(() => null)])) as any[] | null;
    if (!targets) return null;

    createdTab = await CDP.New({ host, port, url: "about:blank" });
    client = await CDP({ host, port, target: createdTab.id });
    const { Page, Runtime } = client;

    await Page.enable();
    await Page.navigate({ url: startUrl });
    await Promise.race([new Promise<void>((res) => Page.loadEventFired.once?.(res) ?? Page.loadEventFired(res)), sleep(NAV_TIMEOUT_MS)]).catch(() => {});
    await sleep(1500); // антибот-cookie выставляются после загрузки

    const expression = `(async () => {
      try {
        const r = await fetch(${JSON.stringify(apiUrl)}, { credentials: "include", signal: AbortSignal.timeout(${FETCH_TIMEOUT_MS}) });
        return JSON.stringify({ s: r.status, b: await r.text() });
      } catch (e) {
        return JSON.stringify({ s: 0, b: null });
      }
    })()`;

    const ev = (await Promise.race([
      Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true }),
      sleep(FETCH_TIMEOUT_MS + 3000).then(() => null),
    ])) as any;

    const value = ev?.result?.value;
    if (typeof value !== "string") return { status: 0, body: null };
    const parsed = JSON.parse(value) as { s: number; b: string | null };
    return { status: parsed.s, body: parsed.b };
  } catch {
    return null;
  } finally {
    try {
      await client?.close();
    } catch {
      /* ignore */
    }
    // закрываем только свою вкладку; вкладки пользователя не трогаем
    if (createdTab?.id) {
      try {
        const CDP2 = await loadCri();
        const { host: h, port: p } = cdpHostPort();
        await CDP2.Close({ host: h, port: p, id: createdTab.id });
      } catch {
        /* ignore */
      }
    }
  }
}
