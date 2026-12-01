"use client";

import { ExternalLink, Loader2, Package, RefreshCw, Trash2, TrendingDown, TrendingUp, Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { MarketplaceBadge } from "./mp-badge";
import { PriceHistoryChart } from "./chart";
import { formatDayFull, formatRub, type FavoriteDto, type MarketplaceId } from "./types";

interface Props {
  favorites: FavoriteDto[];
  loading: boolean;
  refreshing: boolean;
  onUpdate: (id: string) => void;
  onDelete: (id: string) => void;
}

export function FavoritesPanel({ favorites, loading, refreshing, onUpdate, onDelete }: Props) {
  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-16 text-zinc-500">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        Загружаем избранное…
      </div>
    );
  }

  if (favorites.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-12 text-center">
        <Package className="mx-auto mb-3 h-10 w-10 text-zinc-300" aria-hidden="true" />
        <p className="font-medium text-zinc-700">В избранном пока пусто</p>
        <p className="mx-auto mt-1 max-w-md text-sm text-zinc-500">
          Найдите товар во вкладке «Поиск» и нажмите «В избранное» — с этого момента каждый день будет
          сохраняться цена и строиться график динамики.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-zinc-500">
          Товаров: <span className="font-semibold text-zinc-700">{favorites.length}</span>
          {refreshing && (
            <span className="ml-3 inline-flex items-center gap-1 text-amber-700">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              обновляем цены с площадок…
            </span>
          )}
        </p>
      </div>

      {favorites.map((fav) => (
        <FavoriteCard key={fav.id} fav={fav} onUpdate={onUpdate} onDelete={onDelete} />
      ))}
    </div>
  );
}

function FavoriteCard({ fav, onUpdate, onDelete }: { fav: FavoriteDto; onUpdate: (id: string) => void; onDelete: (id: string) => void }) {
  return (
    <article className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="flex gap-4">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-zinc-50">
          {fav.imageUrl ? (
             
            <img
              src={fav.imageUrl}
              alt={fav.name}
              loading="lazy"
              className="max-h-full max-w-full object-contain p-1"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = "none";
              }}
            />
          ) : (
            <Package className="h-6 w-6 text-zinc-300" aria-hidden="true" />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <MarketplaceBadge market={fav.marketplace as MarketplaceId} />
            <span className="text-xs text-zinc-400">с {formatDayFull(fav.points[0]?.day ?? fav.createdAt.slice(0, 10))}</span>
          </div>
          <h3 className="mt-1 line-clamp-2 text-sm font-medium leading-snug text-zinc-900">{fav.name}</h3>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <PriceWithDelta fav={fav} />
            <span className="text-xs text-zinc-500">
              мин <span className="font-semibold text-emerald-700">{formatRub(fav.minPrice ?? 0)}</span>
              {" · "}
              макс <span className="font-semibold text-rose-700">{formatRub(fav.maxPrice ?? 0)}</span>
              {" · "}
              точек: {fav.points.length}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col justify-center gap-2 sm:flex-row sm:items-center">
          <Dialog>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline">
                <TrendingUp className="h-4 w-4" aria-hidden="true" />
                Динамика
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <div className="mb-1">
                  <MarketplaceBadge market={fav.marketplace as MarketplaceId} />
                </div>
                <DialogTitle className="text-left text-base leading-snug">{fav.name}</DialogTitle>
                <DialogDescription className="text-left">
                  Ежедневная динамика цен · точек: {fav.points.length}
                </DialogDescription>
              </DialogHeader>
              <PriceHistoryChart points={fav.points} />
              <FavoriteStats fav={fav} />
              <div className="flex gap-2">
                <Button asChild variant="outline" size="sm" className="flex-1">
                  <a href={fav.productUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    Открыть на площадке
                  </a>
                </Button>
                <Button size="sm" variant="outline" onClick={() => onUpdate(fav.id)}>
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  Обновить цену
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <Button asChild variant="ghost" size="icon" aria-label="Открыть на площадке" className="hidden sm:inline-flex">
            <a href={fav.productUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </a>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Удалить из избранного"
            className="text-zinc-400 hover:text-rose-600"
            onClick={() => onDelete(fav.id)}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </article>
  );
}

function PriceWithDelta({ fav }: { fav: FavoriteDto }) {
  const cur = fav.currentPrice;
  const prev = fav.prevPrice;
  if (cur === null) return <span className="text-lg font-bold text-zinc-900">—</span>;
  if (prev === null || prev === cur) {
    return (
      <span className="flex items-center gap-1 text-lg font-bold text-zinc-900">
        {formatRub(cur)}
        {prev === cur && <Minus className="h-4 w-4 text-zinc-400" aria-label="Без изменений" />}
      </span>
    );
  }
  const delta = cur - prev;
  const pct = Math.round((delta / prev) * 1000) / 10;
  const up = delta > 0;
  return (
    <span className="flex items-baseline gap-2">
      <span className="text-lg font-bold text-zinc-900">{formatRub(cur)}</span>
      <span className={`flex items-center gap-0.5 text-xs font-semibold ${up ? "text-rose-600" : "text-emerald-600"}`}>
        {up ? <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> : <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />}
        {up ? "+" : ""}
        {delta.toLocaleString("ru-RU")} ₽ ({up ? "+" : ""}
        {pct}%)
      </span>
    </span>
  );
}

function FavoriteStats({ fav }: { fav: FavoriteDto }) {
  const first = fav.firstPrice;
  const cur = fav.currentPrice;
  const totalDelta = first !== null && cur !== null ? cur - first : null;
  const totalPct = first !== null && cur !== null && first > 0 ? Math.round((totalDelta! / first) * 1000) / 10 : null;
  const items: Array<{ label: string; value: string; tone?: string }> = [
    { label: "Текущая", value: cur !== null ? formatRub(cur) : "—", tone: "font-bold" },
    { label: "Минимум", value: fav.minPrice !== null ? formatRub(fav.minPrice) : "—", tone: "text-emerald-700 font-semibold" },
    { label: "Максимум", value: fav.maxPrice !== null ? formatRub(fav.maxPrice) : "—", tone: "text-rose-700 font-semibold" },
    { label: "При добавлении", value: first !== null ? formatRub(first) : "—" },
    {
      label: "Изменение за всё время",
      value:
        totalDelta !== null
          ? `${totalDelta > 0 ? "+" : ""}${totalDelta.toLocaleString("ru-RU")} ₽${totalPct !== null ? ` (${totalDelta > 0 ? "+" : ""}${totalPct}%)` : ""}`
          : "—",
      tone: totalDelta !== null ? (totalDelta > 0 ? "text-rose-600 font-semibold" : "text-emerald-600 font-semibold") : "",
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-lg bg-zinc-50 p-3 sm:grid-cols-3 lg:grid-cols-5">
      {items.map((it) => (
        <div key={it.label}>
          <p className="text-xs text-zinc-500">{it.label}</p>
          <p className={`mt-0.5 text-sm text-zinc-900 ${it.tone ?? ""}`}>{it.value}</p>
        </div>
      ))}
    </div>
  );
}
