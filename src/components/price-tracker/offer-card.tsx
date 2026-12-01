"use client";

import { Heart, Package, Star, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarketplaceBadge } from "./mp-badge";
import { formatRub, type Offer } from "./types";

interface Props {
  offer: Offer;
  isBestPrice: boolean;
  isFavorite: boolean;
  onAddFavorite: (offer: Offer) => void;
}

export function OfferCard({ offer, isBestPrice, isFavorite, onAddFavorite }: Props) {
  const discount =
    offer.oldPrice && offer.oldPrice > offer.price
      ? Math.round((1 - offer.price / offer.oldPrice) * 100)
      : null;

  return (
    <article className="group flex flex-col rounded-xl border border-zinc-200 bg-white p-4 transition-shadow hover:shadow-md">
      <div className="relative mb-3 flex h-40 items-center justify-center overflow-hidden rounded-lg bg-zinc-50">
        {offer.imageUrl ? (
           
          <img
            src={offer.imageUrl}
            alt={offer.name}
            loading="lazy"
            className="max-h-full max-w-full object-contain p-2"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = "none";
            }}
          />
        ) : null}
        <Package className="absolute h-8 w-8 text-zinc-300 -z-0" aria-hidden="true" />
        {isBestPrice && (
          <span className="absolute left-2 top-2 rounded-md bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white">
            Лучшая цена
          </span>
        )}
      </div>

      {offer.brand && <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{offer.brand}</p>}
      <h3 className="mt-0.5 line-clamp-2 min-h-[2.5rem] text-sm leading-snug text-zinc-900" title={offer.name}>
        {offer.name}
      </h3>

      <div className="mt-2 flex items-center justify-between gap-2">
        <MarketplaceBadge market={offer.marketplace} />
        <div className="flex items-center gap-1 text-xs text-zinc-500">
          {offer.rating !== null && (
            <span className="flex items-center gap-0.5">
              <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
              {offer.rating.toFixed(1)}
            </span>
          )}
          {offer.reviews !== null && <span>{offer.reviews.toLocaleString("ru-RU")} отз.</span>}
        </div>
      </div>

      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-xl font-bold text-zinc-900">{formatRub(offer.price)}</span>
        {offer.oldPrice && discount ? (
          <>
            <span className="text-sm text-zinc-400 line-through">{formatRub(offer.oldPrice)}</span>
            <span className="text-xs font-semibold text-rose-600">−{discount}%</span>
          </>
        ) : null}
      </div>

      <div className="mt-3 flex gap-2 pt-1">
        <Button asChild variant="outline" size="sm" className="flex-1">
          <a href={offer.productUrl} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            Открыть
          </a>
        </Button>
        <Button
          size="sm"
          className="flex-1"
          disabled={isFavorite}
          onClick={() => onAddFavorite(offer)}
          aria-label={isFavorite ? "Уже в избранном" : "Добавить в избранное"}
        >
          <Heart className={isFavorite ? "h-4 w-4 fill-rose-500 text-rose-500" : "h-4 w-4"} aria-hidden="true" />
          {isFavorite ? "В избранном" : "В избранное"}
        </Button>
      </div>
    </article>
  );
}
