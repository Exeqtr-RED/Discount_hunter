"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search, RefreshCw, ShoppingCart, Trash2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import { ComparisonPanel } from "@/components/price-tracker/comparison";
import { FavoritesPanel } from "@/components/price-tracker/favorites";
import { OfferCard } from "@/components/price-tracker/offer-card";
import { formatRub, type FavoriteDto, type MarketplaceId, type Offer, type SearchResponse, type SourceState } from "@/components/price-tracker/types";

const MARKETS: Array<{ id: MarketplaceId; label: string }> = [
  { id: "wb", label: "Wildberries" },
  { id: "ozon", label: "Ozon" },
  { id: "yam", label: "Яндекс Маркет" },
];

type SortKey = "price_asc" | "price_desc" | "rating" | "reviews";

const SOURCE_PILL: Record<SourceState, string> = {
  ok: "border-zinc-300 bg-zinc-50 text-zinc-800",
  empty: "border-zinc-300 bg-zinc-50 text-zinc-500",
  blocked: "border-amber-300 bg-amber-50 text-amber-800",
  error: "border-rose-300 bg-rose-50 text-rose-700",
};

const SOURCE_LABEL: Record<SourceState, string> = {
  ok: "",
  empty: "нет результатов",
  blocked: "заблокирован",
  error: "ошибка",
};

export default function Home() {
  const { toast } = useToast();

  const [tab, setTab] = useState("search");
  const [input, setInput] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // фильтры результатов
  const [markets, setMarkets] = useState<Set<MarketplaceId>>(new Set(["wb", "ozon", "yam"]));
  const [sort, setSort] = useState<SortKey>("price_asc");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  // избранное
  const [favorites, setFavorites] = useState<FavoriteDto[]>([]);
  const [favLoading, setFavLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const favLoadedOnce = useRef(false);

  const loadFavorites = useCallback(
    async (withRefresh: boolean, silent: boolean) => {
      if (!silent) setFavLoading(true);
      if (withRefresh) setRefreshing(true);
      try {
        const res = await fetch(`/api/favorites${withRefresh ? "?refresh=1" : ""}`, { cache: "no-store" });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error ?? "Ошибка загрузки избранного");
        setFavorites(json.favorites as FavoriteDto[]);
        if (withRefresh && json.refresh) {
          const blockedCount = (json.refresh as Array<{ state: string }>).filter((r) => r.state === "blocked").length;
          const errCount = (json.refresh as Array<{ state: string }>).filter((r) => r.state === "error").length;
          if (blockedCount + errCount > 0) {
            toast({
              title: "Цены обновлены с оговорками",
              description: `Не удалось обновить ${blockedCount + errCount} из ${json.refresh.length} товаров (площадки блокируют запросы с серверного IP).`,
            });
          } else if (json.refresh.length > 0) {
            toast({ title: "Цены обновлены", description: "Дневная динамика пополнена свежими значениями." });
          }
        }
      } catch (e) {
        toast({ title: "Ошибка", description: e instanceof Error ? e.message : "Не удалось загрузить избранное", variant: "destructive" });
      } finally {
        setFavLoading(false);
        if (withRefresh) setRefreshing(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    loadFavorites(false, false);
    favLoadedOnce.current = true;
  }, [loadFavorites]);

  // при открытии вкладки избранного подтягиваем свежие цены
  const handleTabChange = (value: string) => {
    setTab(value);
    if (value === "favorites" && favLoadedOnce.current) {
      loadFavorites(true, true);
    }
  };

  const doSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const q = input.trim();
    if (!q || searching) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Ошибка поиска");
      setData(json as SearchResponse);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Не удалось выполнить поиск");
      setData(null);
    } finally {
      setSearching(false);
    }
  };

  const addFavorite = async (offer: Offer) => {
    try {
      const res = await fetch("/api/favorites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          marketplace: offer.marketplace,
          externalId: offer.externalId,
          query: data?.query ?? "",
          name: offer.name,
          brand: offer.brand,
          imageUrl: offer.imageUrl,
          productUrl: offer.productUrl,
          price: offer.price,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Не удалось добавить");
      const fav = json.favorite as FavoriteDto | null;
      if (fav) {
        setFavorites((prev) => [fav, ...prev.filter((f) => f.id !== fav.id)]);
      }
      toast({ title: "Добавлено в избранное", description: "Ежедневная динамика цен начнёт собираться с сегодняшнего дня." });
    } catch (err) {
      toast({
        title: "Ошибка",
        description: err instanceof Error ? err.message : "Не удалось добавить в избранное",
        variant: "destructive",
      });
    }
  };

  const deleteFavorite = async (id: string) => {
    const prev = favorites;
    setFavorites((cur) => cur.filter((f) => f.id !== id));
    try {
      const res = await fetch(`/api/favorites?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Не удалось удалить");
      toast({ title: "Удалено из избранного" });
    } catch (err) {
      setFavorites(prev);
      toast({ title: "Ошибка", description: err instanceof Error ? err.message : "Не удалось удалить", variant: "destructive" });
    }
  };

  const updateOne = async (id: string) => {
    setRefreshing(true);
    try {
      const res = await fetch("/api/favorites?refresh=1", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Ошибка обновления");
      setFavorites(json.favorites as FavoriteDto[]);
      const report = (json.refresh ?? []).find((r: { favoriteId: string }) => r.favoriteId === id);
      if (report?.state === "ok") {
        toast({ title: "Цена обновлена", description: report.price ? `Текущая цена: ${formatRub(report.price)}` : undefined });
      } else if (report) {
        toast({ title: "Не удалось обновить цену", description: report.message ?? "Площадка не ответила", variant: "destructive" });
      }
    } catch (err) {
      toast({ title: "Ошибка", description: err instanceof Error ? err.message : "Не удалось обновить", variant: "destructive" });
    } finally {
      setRefreshing(false);
    }
  };

  const toggleMarket = (id: MarketplaceId) => {
    setMarkets((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        if (next.size > 1) next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const filtered = useMemo(() => {
    if (!data) return [];
    const min = Number(minPrice) || 0;
    const max = Number(maxPrice) || Infinity;
    const arr = data.results.filter(
      (o) => markets.has(o.marketplace) && o.price >= min && o.price <= max,
    );
    switch (sort) {
      case "price_asc":
        return arr.sort((a, b) => a.price - b.price);
      case "price_desc":
        return arr.sort((a, b) => b.price - a.price);
      case "rating":
        return arr.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
      case "reviews":
        return arr.sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0));
    }
  }, [data, markets, sort, minPrice, maxPrice]);

  const bestPrice = filtered.length ? Math.min(...filtered.map((o) => o.price)) : null;
  const favoriteKeys = useMemo(() => new Set(favorites.map((f) => `${f.marketplace}:${f.externalId}`)), [favorites]);
  const bestOverall = data && data.results.length ? Math.min(...data.results.map((o) => o.price)) : null;

  return (
    <div className="flex min-h-screen flex-col bg-zinc-50/60">
      <header className="sticky top-0 z-40 border-b border-zinc-200 bg-white/95 backdrop-blur">
        <div className="mx-auto w-full max-w-6xl px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-zinc-900 text-white">
                <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <h1 className="text-lg font-bold leading-tight text-zinc-900">Агрегатор цен маркетплейсов</h1>
                <p className="text-xs text-zinc-500">Wildberries · Ozon · Яндекс Маркет — только реальные данные с площадок</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {favorites.length > 0 && (
                <Button variant="outline" size="sm" onClick={() => loadFavorites(true, true)} disabled={refreshing}>
                  {refreshing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-4 w-4" aria-hidden="true" />}
                  Обновить цены
                </Button>
              )}
            </div>
          </div>

          <Tabs value={tab} onValueChange={handleTabChange} className="mt-3">
            <TabsList>
              <TabsTrigger value="search">Поиск</TabsTrigger>
              <TabsTrigger value="favorites">
                Избранное{favorites.length > 0 ? ` (${favorites.length})` : ""}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        <Tabs value={tab} onValueChange={handleTabChange}>
          <TabsContent value="search" className="mt-0 space-y-6">
            <form onSubmit={doSearch} className="flex flex-col gap-3 rounded-xl border border-zinc-200 bg-white p-4 sm:p-6" role="search">
              <div className="flex flex-col gap-3 sm:flex-row">
                <Input
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Что ищем? Например: iPhone 15, кофемашина, ноутбук…"
                  className="h-11 flex-1 text-base"
                  aria-label="Поисковый запрос"
                  maxLength={120}
                />
                <Button type="submit" size="lg" className="h-11 sm:w-40" disabled={searching || !input.trim()}>
                  {searching ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
                  {searching ? "Ищем…" : "Найти"}
                </Button>
              </div>
              <p className="text-xs text-zinc-500">
                Запрос уходит напрямую на все три площадки. Поиск занимает несколько секунд: Яндекс Маркет отвечает сразу,
                WB и Ozon могут блокировать запросы с серверных IP — их статусы видно под формой.
              </p>
            </form>

            {data && (
              <>
                <TooltipProvider delayDuration={100}>
                  <div className="flex flex-wrap items-center gap-2" aria-label="Статусы площадок">
                    <span className="text-sm text-zinc-500">Источники:</span>
                    {data.sources.map((s) => (
                      <Tooltip key={s.marketplace}>
                        <TooltipTrigger asChild>
                          <Badge variant="outline" className={`${SOURCE_PILL[s.state]} cursor-help px-3 py-1`}>
                            {MARKETS.find((m) => m.id === s.marketplace)?.label}
                            {s.state === "ok" ? ` · ${s.count}` : ` · ${SOURCE_LABEL[s.state]}`}
                          </Badge>
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs text-xs">
                          {s.message ?? `Найдено товаров: ${s.count}`}
                          {data.cached ? " (кэш 5 мин)" : ""}
                        </TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                </TooltipProvider>

                <ComparisonPanel sources={data.sources} results={data.results} />

                <section aria-label="Фильтры и сортировка" className="rounded-xl border border-zinc-200 bg-white p-4 sm:p-6">
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
                    <div className="col-span-2">
                      <Label className="mb-1.5 block text-xs text-zinc-500">Сортировка</Label>
                      <Select value={sort} onValueChange={(v) => setSort(v as SortKey)}>
                        <SelectTrigger aria-label="Сортировка">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="price_asc">Сначала дешевле</SelectItem>
                          <SelectItem value="price_desc">Сначала дороже</SelectItem>
                          <SelectItem value="rating">По рейтингу</SelectItem>
                          <SelectItem value="reviews">По отзывам</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label htmlFor="min-price" className="mb-1.5 block text-xs text-zinc-500">Цена от, ₽</Label>
                      <Input id="min-price" inputMode="numeric" value={minPrice} onChange={(e) => setMinPrice(e.target.value.replace(/\D/g, ""))} placeholder="0" />
                    </div>
                    <div>
                      <Label htmlFor="max-price" className="mb-1.5 block text-xs text-zinc-500">Цена до, ₽</Label>
                      <Input id="max-price" inputMode="numeric" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value.replace(/\D/g, ""))} placeholder="∞" />
                    </div>
                    <div className="col-span-2">
                      <Label className="mb-1.5 block text-xs text-zinc-500">Площадки</Label>
                      <div className="flex flex-wrap gap-2">
                        {MARKETS.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => toggleMarket(m.id)}
                            aria-pressed={markets.has(m.id)}
                            className={`rounded-lg border px-3 py-1.5 text-sm transition-colors ${
                              markets.has(m.id)
                                ? "border-zinc-900 bg-zinc-900 text-white"
                                : "border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50"
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </section>

                {filtered.length > 0 ? (
                  <section aria-label="Результаты поиска">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="text-base font-semibold text-zinc-900">
                        Найдено: {filtered.length}{" "}
                        <span className="font-normal text-zinc-500">по запросу «{data.query}»</span>
                      </h2>
                      {bestOverall !== null && (
                        <p className="text-sm text-zinc-600">
                          Самая низкая цена: <span className="font-bold text-emerald-700">{formatRub(bestOverall)}</span>
                        </p>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                      {filtered.map((offer) => (
                        <OfferCard
                          key={`${offer.marketplace}-${offer.externalId}`}
                          offer={offer}
                          isBestPrice={bestPrice === offer.price}
                          isFavorite={favoriteKeys.has(`${offer.marketplace}:${offer.externalId}`)}
                          onAddFavorite={addFavorite}
                        />
                      ))}
                    </div>
                  </section>
                ) : (
                  <div className="rounded-xl border border-dashed border-zinc-300 bg-white p-10 text-center text-zinc-500">
                    {data.results.length > 0
                      ? "Ни один товар не подходит под фильтры — ослабьте условия."
                      : "Ничего не найдено. Все три площадки не вернули результатов по этому запросу."}
                  </div>
                )}
              </>
            )}

            {searchError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700" role="alert">
                {searchError}
              </div>
            )}
          </TabsContent>

          <TabsContent value="favorites" className="mt-0 space-y-4">
            <FavoritesPanel
              favorites={favorites}
              loading={favLoading && favorites.length === 0}
              refreshing={refreshing}
              onUpdate={updateOne}
              onDelete={deleteFavorite}
            />
          </TabsContent>
        </Tabs>
      </main>

      <footer className="mt-auto border-t border-zinc-200 bg-white pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto w-full max-w-6xl px-4 py-4 text-xs text-zinc-500">
          Цены запрашиваются напрямую с wildberries.ru, ozon.ru и market.yandex.ru в реальном времени, без выдуманных
          данных. Результаты поиска кэшируются на 5 минут. WB и Ozon блокируют запросы с облачных IP — с домашнего
          интернета все три площадки отвечают штатно.
        </div>
      </footer>
    </div>
  );
}
