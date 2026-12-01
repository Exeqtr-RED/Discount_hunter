"use client";

import { formatDayFull, formatDayShort, formatRub, type PointDto } from "./types";

import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface Props {
  points: PointDto[];
}

/** Линейный график ежедневной динамики цен с пометками минимума и максимума */
export function PriceHistoryChart({ points }: Props) {
  const sorted = [...points].sort((a, b) => (a.day < b.day ? -1 : 1));
  const prices = sorted.map((p) => p.price);
  const minPrice = prices.length ? Math.min(...prices) : null;
  const maxPrice = prices.length ? Math.max(...prices) : null;
  const minDay = minPrice !== null ? sorted.find((p) => p.price === minPrice)?.day : undefined;
  const maxDay = maxPrice !== null ? [...sorted].reverse().find((p) => p.price === maxPrice)?.day : undefined;
  const flat = minPrice === maxPrice;

  return (
    <div className="h-64 w-full" role="img" aria-label="График динамики цен по дням">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={sorted} margin={{ top: 28, right: 28, bottom: 4, left: 4 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
          <XAxis
            dataKey="day"
            tickFormatter={formatDayShort}
            minTickGap={20}
            fontSize={12}
            tickLine={false}
            axisLine={{ stroke: "#d4d4d8" }}
          />
          <YAxis
            domain={["auto", "auto"]}
            fontSize={12}
            tickLine={false}
            axisLine={false}
            width={78}
            tickFormatter={(v: number) => `${v.toLocaleString("ru-RU")} ₽`}
          />
          <Tooltip
            formatter={(value) => [`${formatRub(Number(value))}`, "Цена"]}
            labelFormatter={(label) => formatDayFull(String(label))}
            contentStyle={{ borderRadius: 8, border: "1px solid #e4e4e7", fontSize: 13 }}
          />
          <Line
            type="monotone"
            dataKey="price"
            stroke="#18181b"
            strokeWidth={2}
            dot={{ r: 3, fill: "#18181b" }}
            activeDot={{ r: 5 }}
          />
          {minDay && minPrice !== null && !flat && (
            <ReferenceDot
              x={minDay}
              y={minPrice}
              r={6}
              fill="#059669"
              stroke="#ffffff"
              strokeWidth={2}
              label={{ value: `мин ${formatRub(minPrice)}`, position: "top", fill: "#059669", fontSize: 11 }}
            />
          )}
          {maxDay && maxPrice !== null && !flat && (
            <ReferenceDot
              x={maxDay}
              y={maxPrice}
              r={6}
              fill="#e11d48"
              stroke="#ffffff"
              strokeWidth={2}
              label={{ value: `макс ${formatRub(maxPrice)}`, position: "bottom", fill: "#e11d48", fontSize: 11 }}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
