import fs from "node:fs";
import path from "node:path";

/**
 * Канал запросов через настоящий браузер (Playwright + Chromium).
 *
 * Антиботы WB и Ozon отличают HTTP-клиент (Node fetch) от браузера по
 * TLS-отпечатку, набору заголовков и поведению — и отклоняют запросы даже
 * с домашнего IP. Этот канал открывает страницу сайта в Chromium и выполняет
 * fetch уже из контекста страницы: настоящий браузерный TLS, cookies,
 * заголовки — как у обычного посетителя.
 *
 * Канал опционален: если playwright не установлен, адаптеры честно
 * продолжают сообщать статус «заблокировано».
 *
 * Установка (в папке проекта):
 *   npm i playwright
 *   npx playwright install chromium
 *
 * Переменные окружения:
 *   DISABLE_BROWSER_CHANNEL=1  — выключить канал
 *   BROWSER_HEADLESS=0         — показывать окно браузера (иногда нужно Ozon)
 */

const PROFILE_DIR = path.join(process.cwd(), ".browser-profile");
const NAV_TIMEOUT_MS = 25_000;

export interface BrowserChannelResult {
  status: number;
  body: string | null;
}

type PW = any;

// Состояние храним в globalThis: при dev-перезагрузках модулей Next
// создаёт новые экземпляры модуля, а один процесс браузера должен быть один.
const g = globalThis as any;
g.__mpBrowserContextPromise ??= null;

async function loadPlaywright(): Promise<PW | null> {
  // 1) CJS-резолюция от корня проекта: находит локальную установку
  //    (npm i playwright) и глобальную (как в этой песочнице)
  try {
    const { createRequire } = await import("node:module");
    const req = createRequire(path.join(process.cwd(), "package.json"));
    return req("playwright") as PW;
  } catch {
    /* playwright не найден рядом с проектом */
  }
  // 2) обычный ESM-импорт (страховка)
  try {
    const specifier = "playwright";
    // webpackIgnore/turbopackIgnore: не пытаться bundle'ить опциональный пакет
    const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ specifier)) as any;
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

/**
 * На настольных ОС по умолчанию показываем окно браузера: headless-Chrome
 * представляется как «HeadlessChrome» — антиботы WB/Ozon блокируют его
 * мгновенно, даже с домашнего IP. Видимое окно = настоящий отпечаток.
 */
function defaultHeadless(): boolean {
  const env = process.env.BROWSER_HEADLESS;
  if (env !== undefined) return env !== "0";
  return !(process.platform === "win32" || process.platform === "darwin");
}

async function getContext(): Promise<PW | null> {
  if (process.env.DISABLE_BROWSER_CHANNEL === "1") return null;
  if (g.__mpBrowserContextPromise) return g.__mpBrowserContextPromise;

  g.__mpBrowserContextPromise = (async (): Promise<PW | null> => {
    const pw = await loadPlaywright();
    if (!pw?.chromium) return null;
    try {
      fs.mkdirSync(PROFILE_DIR, { recursive: true });
      const headless = defaultHeadless();
      const base: Record<string, unknown> = {
        headless,
        locale: "ru-RU",
        timezoneId: "Europe/Moscow",
        viewport: { width: 1366, height: 768 },
        args: [
          "--disable-blink-features=AutomationControlled",
          "--no-sandbox",
          "--disable-dev-shm-usage",
        ],
      };
      // В headless подменяем UA: «HeadlessChrome» — мгновенный бан антибота
      if (headless) {
        base.userAgent =
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
      }
      // Приоритет: настоящий Chrome пользователя → Edge → собственный Chromium.
      // Постоянный профиль: cookies антибота сохраняются между запусками.
      for (const channel of ["chrome", "msedge", undefined]) {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            return await pw.chromium.launchPersistentContext(PROFILE_DIR, { ...base, channel });
          } catch {
            if (attempt === 0) {
              // профиль мог остаться заблокированным после падения/закрытия
              // предыдущего браузера — чистим лок-файлы и пробуем ещё раз
              for (const lock of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
                try {
                  fs.rmSync(path.join(PROFILE_DIR, lock), { force: true });
                } catch {
                  /* ignore */
                }
              }
            }
          }
        }
      }
      return null;
    } catch {
      return null;
    }
  })();

  return g.__mpBrowserContextPromise;
}

/** Установлен и запущен ли браузерный канал (для сообщений в интерфейсе) */
export async function browserChannelAvailable(): Promise<boolean> {
  return (await getContext()) !== null;
}

/** Страница блокировки: «...» у WB, «Похоже, нет соединения» у Ozon */
function isBlockPage(title: string): boolean {
  const t = (title || "").trim();
  return t.length < 5 || t.includes("нет соединения");
}

/**
 * Открывает страницу на startUrl, затем из контекста страницы выполняет
 * fetch(apiUrl) — с браузерными cookies, TLS и заголовками.
 * Возвращает null, если канал недоступен.
 */
export async function browserFetch(
  startUrl: string,
  apiUrl: string,
  settleMs = 1500,
): Promise<BrowserChannelResult | null> {
  const ctx = await getContext();
  if (!ctx) return null;

  const page = await ctx.newPage();
  try {
    page.setDefaultTimeout(NAV_TIMEOUT_MS);
    await page.goto(startUrl, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });

    // антибот может держать страницу блокировки несколько секунд, пока
    // проверяет браузер — ждём, пока пропустит (перезагружаем при надобности)
    for (let i = 0; i < 4; i++) {
      const title = (await page.title().catch(() => "")) || "";
      if (!isBlockPage(title)) break;
      await page.waitForTimeout(2000);
      await page.reload({ waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS }).catch(() => {});
    }
    await page.waitForTimeout(settleMs); // сайту нужно время выставить антибот-cookie

    const out = (await page.evaluate(
      async ({ url, ms }: { url: string; ms: number }) => {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(ms), credentials: "include" });
          return { status: r.status, body: await r.text() };
        } catch (e: unknown) {
          return { status: 0, body: null };
        }
      },
      { url: apiUrl, ms: NAV_TIMEOUT_MS },
    )) as { status: number; body: string | null };

    return { status: out.status, body: out.body };
  } catch {
    // ошибка навигации часто означает, что браузер закрыли (например, окно) —
    // сбрасываем синглтон, чтобы следующий запрос запустил браузер заново
    g.__mpBrowserContextPromise = null;
    return { status: 0, body: null };
  } finally {
    try {
      await page.close();
    } catch {
      /* страница могла закрыться сама */
    }
  }
}
