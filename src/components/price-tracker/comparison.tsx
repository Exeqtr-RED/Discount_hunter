"use client";

import { marketplaceBarColor, marketplaceName } from "./mp-badge";
import { formatRub, type MarketplaceId, type Offer, type SourceStatus } from "./types";

interface Props {
  sources: SourceStatus[];
  results: Offer[];
}

interface Row {
  market: MarketplaceId;
  best: number | null;
  count: number;
  state: SourceStatus["state"];
  message?: string;
}

/** Сравнение лучших цен по площадкам (столбики) */
export function ComparisonPanel({ sources, results }: Props) {
  const rows: Row[] = sources.map((s) => {
    const offers = results.filter((r) => r.marketplace === s.marketplace);
    return {
      market: s.marketplace,
      best: offers.length ? Math.min(...offers.map((o) => o.price)) : null,
      count: offers.length,
      state: s.state,
      message: s.message,
    };
  });

  const active = rows.filter((r) => r.best !== null);
  if (rows.every((r) => r.state !== "ok")) return null;

  const max = active.length ? Math.max(...active.map((r) => r.best as number)) : 0;
  const min = active.length ? Math.min(...active.map((r) => r.best as number)) : 0;

  return (
    <section
      aria-label="Сравнение лучших цен по площадкам"
      className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-6"
    >
      <h2 className="mb-1 text-base font-semibold text-zinc-900">Лучшие цены по площадкам</h2>
      <p className="mb-4 text-sm text-zinc-500">Минимальная цена среди найденных товаров каждого маркетплейса</p>
      <div className="space-y-3">
        {rows.map((row) => {
          const isWinner = row.best !== null && row.best === min && active.length > 1;
          return (
            <div key={row.market} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-4">
              <div className="w-32 shrink-0 text-sm font-medium text-zinc-700">{marketplaceName(row.market)}</div>
              <div className="relative h-8 flex-1 overflow-hidden rounded-lg bg-zinc-100">
                {row.best !== null && max > 0 && (
                  <div
                    className={`flex h-full items-center justify-end rounded-lg px-3 text-sm font-semibold text-white transition-all ${marketplaceBarColor(row.market)}`}
                    style={{ width: `${Math.max((row.best / max) * 100, 18)}%` }}
                  >
                    {formatRub(row.best)}
                    {isWinner && <span className="ml-2 hidden text-xs font-bold sm:inline">лучшая</span>}
                  </div>
                )}
                {row.best === null && (
                  <div className="flex h-full items-center px-3 text-xs text-zinc-500">
                    {stateLabel(row.state, row.message)}
                  </div>
                )}
              </div>
              <div className="w-24 shrink-0 text-right text-xs text-zinc-500 sm:text-left">
                {row.count > 0 ? `${row.count} тов.` : ""}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function stateLabel(state: SourceStatus["state"], message?: string): string {
  switch (state) {
    case "ok":
      return "";
    case "empty":
      return "Ничего не найдено";
    case "blocked":
      return message ?? "Площадка заблокировала запрос";
    case "error":
      return message ?? "Ошибка запроса";
  }
}
