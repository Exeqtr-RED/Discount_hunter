import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { refreshAllFavorites, toFavoriteDto, type FavoriteDto, type RefreshReportItem } from "@/lib/favorites";
import { todayMoscow, type MarketplaceId } from "@/lib/marketplaces";

const MARKETS: MarketplaceId[] = ["wb", "ozon", "yam"];

const addSchema = z.object({
  marketplace: z.enum(["wb", "ozon", "yam"]),
  externalId: z.string().min(1).max(64),
  query: z.string().max(120).default(""),
  name: z.string().min(1).max(300),
  brand: z.string().max(120).nullish(),
  imageUrl: z.string().max(500).nullish(),
  productUrl: z.string().url().max(500),
  price: z.number().int().positive().max(100_000_000),
});

export async function GET(req: NextRequest) {
  try {
    const refresh = req.nextUrl.searchParams.get("refresh") === "1";
    let report: RefreshReportItem[] | null = null;
    if (refresh) {
      report = await refreshAllFavorites();
    }
    const favorites = await db.favorite.findMany({
      include: { points: { select: { id: true, day: true, price: true } } },
      orderBy: { createdAt: "desc" },
    });
    const dtos: FavoriteDto[] = favorites.map(toFavoriteDto);
    return NextResponse.json({ favorites: dtos, refresh: report });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ошибка базы данных" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = addSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Некорректные данные товара" }, { status: 400 });
    }
    const data = parsed.data;
    if (!MARKETS.includes(data.marketplace)) {
      return NextResponse.json({ error: "Неизвестный маркетплейс" }, { status: 400 });
    }

    const day = todayMoscow();
    const favorite = await db.favorite.upsert({
      where: { marketplace_externalId: { marketplace: data.marketplace, externalId: data.externalId } },
      create: {
        marketplace: data.marketplace,
        externalId: data.externalId,
        query: data.query,
        name: data.name,
        brand: data.brand ?? null,
        imageUrl: data.imageUrl ?? null,
        productUrl: data.productUrl,
      },
      update: {}, // уже в избранном — ничего не меняем
      include: { points: { select: { id: true, day: true, price: true } } },
    });

    // первая дневная точка — цена на момент добавления (минимум за сутки)
    const existing = favorite.points.find((p) => p.day === day);
    if (!existing) {
      await db.pricePoint.create({ data: { favoriteId: favorite.id, day, price: data.price } });
    } else if (data.price < existing.price) {
      await db.pricePoint.update({ where: { id: existing.id }, data: { price: data.price } });
    }

    const updated = await db.favorite.findUnique({
      where: { id: favorite.id },
      include: { points: { select: { id: true, day: true, price: true } } },
    });
    return NextResponse.json({ favorite: updated ? toFavoriteDto(updated) : null });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ошибка базы данных" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Не указан id" }, { status: 400 });
    await db.favorite.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ошибка базы данных" },
      { status: 500 },
    );
  }
}
