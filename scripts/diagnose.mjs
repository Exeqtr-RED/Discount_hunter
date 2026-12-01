// Диагностика канала браузера. Запуск в папке проекта:  node scripts/diagnose.mjs
// Скрипт безопасен: ничего не меняет, только проверяет и печатает.
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const line = (s) => console.log(s);
line("== Диагностика канала браузера (WB / Ozon) ==\n");
line(`Node: ${process.version} | ОС: ${process.platform}`);

const req = createRequire(path.join(process.cwd(), "package.json"));

// 1) playwright установлен?
let pw = null;
try {
  pw = req("playwright");
  line(`[OK] playwright найден: ${path.dirname(req.resolve("playwright"))}`);
} catch {
  line("[X] playwright НЕ установлен в папке проекта. Выполните: npm i playwright");
  process.exit(1);
}

// 2) браузер Chromium скачан?
try {
  const exe = pw.chromium.executablePath();
  if (exe && fs.existsSync(exe)) line(`[OK] Chromium скачан: ${exe}`);
  else line("[X] Chromium НЕ скачан. Выполните: npx playwright install chromium");
} catch (e) {
  line(`[X] Не удалось определить путь Chromium: ${String(e).slice(0, 120)}`);
}

// 3) запуск браузера (как в приложении: Chrome -> Edge -> Chromium; на Windows — видимое окно)
const envHeadless = process.env.BROWSER_HEADLESS;
const headless = envHeadless !== undefined ? envHeadless !== "0" : !(process.platform === "win32" || process.platform === "darwin");
let ctx = null;
let usedChannel = "встроенный Chromium";
const launchOpts = {
  headless,
  locale: "ru-RU",
  timezoneId: "Europe/Moscow",
  viewport: { width: 1366, height: 768 },
  args: ["--disable-blink-features=AutomationControlled", "--no-sandbox", "--disable-dev-shm-usage"],
};
// в headless подменяем UA: «HeadlessChrome» антиботы банят мгновенно
if (headless) {
  launchOpts.userAgent = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
}
for (const channel of ["chrome", "msedge", undefined]) {
  try {
    ctx = await pw.chromium.launchPersistentContext(path.join(os.tmpdir(), "mp-diagnose-profile"), { ...launchOpts, channel });
    usedChannel = channel ? `установленный ${channel.toUpperCase()}` : "встроенный Chromium";
    break;
  } catch {
    /* пробуем следующий */
  }
}
if (!ctx) {
  line("[X] Браузер не запустился ни одним способом. Установите Google Chrome или выполните: npx playwright install chromium");
  process.exit(1);
}
line(`[OK] Браузер запущен (${headless ? "headless" : "ВИДИМОЕ ОКНО"}): ${usedChannel}`);

// 4) проверка площадок: страница + запрос API из контекста страницы
async function testSite(name, home, apiUrl) {
  const page = await ctx.newPage();
  try {
    const resp = await page.goto(home, { waitUntil: "domcontentloaded", timeout: 25000 });
    // ждём, пока антибот пропустит страницу (до ~10 секунд)
    for (let i = 0; i < 4; i++) {
      const t = (await page.title().catch(() => "")).trim();
      if (t.length >= 5 && !t.includes("нет соединения")) break;
      await page.waitForTimeout(2000);
      await page.reload({ waitUntil: "domcontentloaded", timeout: 25000 }).catch(() => {});
    }
    await page.waitForTimeout(1500);
    const title = (await page.title()) || "";
    line(`\n[${name}] страница ${home}`);
    line(`[${name}]   -> HTTP ${resp ? resp.status() : "?"} | заголовок: "${title.slice(0, 60)}"`);

    const out = await page
      .evaluate(async ({ url }) => {
        try {
          const r = await fetch(url, { signal: AbortSignal.timeout(20000), credentials: "include" });
          return { status: r.status, head: (await r.text()).slice(0, 250) };
        } catch (e) {
          return { status: 0, head: String(e).slice(0, 150) };
        }
      }, { url: apiUrl })
      .catch((e) => ({ status: 0, head: String(e).slice(0, 150) }));

    line(`[${name}]   -> запрос API: HTTP ${out.status}`);
    line(`[${name}]   -> начало ответа: ${String(out.head).replace(/\s+/g, " ").slice(0, 180)}`);

    let verdict;
    if (out.status === 200 && String(out.head).trimStart().startsWith("{")) verdict = "ПРОШЛО — получены данные";
    else if (out.status === 200) verdict = "HTTP 200, но ответ не JSON — сработала защита";
    else verdict = "ЗАБЛОКИРОВАНО антиботом";
    line(`[${name}]   => ${verdict}`);
  } catch (e) {
    line(`\n[${name}] ОШИБКА: ${String(e).slice(0, 160)}`);
  } finally {
    try { await page.close(); } catch { /* ignore */ }
  }
}

const query = "носки";
const wbApi =
  "https://search.wb.ru/exactmatch/ru/common/v5/search?appType=1&curr=rub&dest=-1257786&query=" +
  encodeURIComponent(query) +
  "&resultset=catalog&limit=5";
const ozonApi =
  "https://www.ozon.ru/api/composer-api.bx/page/json/v2?url=" +
  encodeURIComponent(`/search/?text=${encodeURIComponent(query)}&sorting=price_asc`);

await testSite("Wildberries", "https://www.wildberries.ru/", wbApi);
await testSite("Ozon", "https://www.ozon.ru/", ozonApi);

await ctx.close();
line("\nГотово. Скопируйте ВЕСЬ вывод выше и пришлите в чат — по нему будет точный диагноз.");
