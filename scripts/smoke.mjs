// Smoke-тест приложения. Запуск: npm run smoke  (сервер должен работать: npm run dev)
// Проверяет поиск по площадкам и избранное через API работающего приложения.
const BASE = process.env.SMOKE_URL || "http://localhost:3000";

const line = (s) => console.log(s);

async function main() {
  line(`== Smoke-тест Discount Hunter (${BASE}) ==\n`);

  // 1) поиск по всем площадкам
  const q = process.argv[2] || "наушники";
  line(`Поиск: "${q}"`);
  const res = await fetch(`${BASE}/api/search?q=${encodeURIComponent(q)}`);
  const data = await res.json();
  if (!res.ok) {
    line(`[X] /api/search -> HTTP ${res.status}: ${JSON.stringify(data)}`);
    process.exit(1);
  }
  for (const s of data.sources ?? []) {
    const mark = s.state === "ok" ? "[OK]" : s.state === "empty" ? "[~] " : "[X]";
    line(`${mark} ${s.marketplace}: ${s.state}, найдено ${s.count}${s.message ? ` — ${s.message.slice(0, 100)}` : ""}`);
  }
  line(`Всего товаров: ${(data.results ?? []).length}\n`);

  // 2) избранное
  const favRes = await fetch(`${BASE}/api/favorites`);
  const fav = await favRes.json();
  if (!favRes.ok) {
    line(`[X] /api/favorites -> HTTP ${favRes.status}: ${JSON.stringify(fav)}`);
    process.exit(1);
  }
  line(`Избранное: ${(fav.favorites ?? []).length} шт.`);
  for (const f of (fav.favorites ?? []).slice(0, 5)) {
    line(`  - ${String(f.name).slice(0, 50)} | точек цены: ${f.points?.length ?? 0} | текущая: ${f.currentPrice ?? "?"} руб.`);
  }

  line("\nГотово. Полные статусы площадок смотрите бейджами в интерфейсе.");
}

main().catch((e) => {
  line(`[X] Сервер недоступен на ${BASE}: ${String(e).slice(0, 120)}`);
  line("Запустите приложение: npm run dev");
  process.exit(1);
});
