"use client";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { MarketplaceId } from "./types";

/** Фирменные цвета площадок как акценты светлого минимализма */
const STYLES: Record<MarketplaceId, { badge: string; bar: string; label: string }> = {
  wb: {
    badge: "border-fuchsia-200 bg-fuchsia-50 text-fuchsia-700",
    bar: "bg-fuchsia-500",
    label: "Wildberries",
  },
  ozon: {
    badge: "border-sky-200 bg-sky-50 text-sky-700",
    bar: "bg-sky-500",
    label: "Ozon",
  },
  yam: {
    badge: "border-amber-300 bg-amber-50 text-amber-800",
    bar: "bg-amber-400",
    label: "Яндекс Маркет",
  },
};

export function MarketplaceBadge({ market, className }: { market: MarketplaceId; className?: string }) {
  const s = STYLES[market];
  return (
    <Badge variant="outline" className={cn(s.badge, "font-medium", className)}>
      {s.label}
    </Badge>
  );
}

export function marketplaceBarColor(market: MarketplaceId): string {
  return STYLES[market].bar;
}

export function marketplaceName(market: MarketplaceId): string {
  return STYLES[market].label;
}
