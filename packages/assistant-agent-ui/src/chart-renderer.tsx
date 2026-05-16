"use client";

import type { AssistantAgentRendererProps } from "./types";

export type AssistantAgentChartKind = "bar" | "line" | "area" | "pie";
export type AssistantAgentChartValue = string | number | null;
export type AssistantAgentChartRow = Record<string, AssistantAgentChartValue>;
export type AssistantAgentChartSeries = {
  key: string;
  label?: string;
  color?: string;
};

export interface AssistantAgentChartData {
  kind: AssistantAgentChartKind;
  title?: string;
  summary?: string;
  x_key?: string;
  y_key?: string;
  label_key?: string;
  value_key?: string;
  series?: Array<string | AssistantAgentChartSeries>;
  rows: AssistantAgentChartRow[];
}

type NormalizedChart = {
  kind: AssistantAgentChartKind;
  title: string;
  summary?: string;
  rows: AssistantAgentChartRow[];
  xKey: string;
  labelKey: string;
  valueKey: string;
  series: Required<AssistantAgentChartSeries>[];
};

const CHART_COLORS = [
  "#2563eb",
  "#16a34a",
  "#f97316",
  "#dc2626",
  "#7c3aed",
  "#0891b2",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return null;
}

function formatValue(value: number): string {
  const absolute = Math.abs(value);
  if (absolute >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (absolute >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`;
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function normalizeRows(value: unknown): AssistantAgentChartRow[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter(isRecord)
    .map((row) => {
      const next: AssistantAgentChartRow = {};
      for (const [key, rawValue] of Object.entries(row)) {
        if (
          typeof rawValue === "string" ||
          typeof rawValue === "number" ||
          rawValue === null
        ) {
          next[key] = rawValue;
        }
      }
      return next;
    })
    .filter((row) => Object.keys(row).length > 0)
    .slice(0, 80);
}

function normalizeSeries(
  value: unknown,
  fallbackKey: string,
): Required<AssistantAgentChartSeries>[] {
  const rawSeries = Array.isArray(value) ? value : [fallbackKey];
  const series = rawSeries
    .map((item, index): Required<AssistantAgentChartSeries> | null => {
      if (typeof item === "string" && item.trim()) {
        return {
          key: item.trim(),
          label: item.trim(),
          color: CHART_COLORS[index % CHART_COLORS.length],
        };
      }

      if (isRecord(item) && typeof item.key === "string" && item.key.trim()) {
        return {
          key: item.key.trim(),
          label:
            typeof item.label === "string" && item.label.trim()
              ? item.label.trim()
              : item.key.trim(),
          color:
            typeof item.color === "string" && item.color.trim()
              ? item.color.trim()
              : CHART_COLORS[index % CHART_COLORS.length],
        };
      }

      return null;
    })
    .filter((item): item is Required<AssistantAgentChartSeries> => item !== null);

  if (series.length > 0) {
    return series.slice(0, 6);
  }

  return [{ key: fallbackKey, label: fallbackKey, color: CHART_COLORS[0] }];
}

function firstNumericKey(rows: AssistantAgentChartRow[]): string | null {
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return keys.find((key) => rows.some((row) => toFiniteNumber(row[key]) !== null)) ?? null;
}

function firstTextKey(rows: AssistantAgentChartRow[]): string | null {
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return keys.find((key) => rows.some((row) => typeof row[key] === "string")) ?? null;
}

function normalizeChart(data: unknown): NormalizedChart | null {
  if (!isRecord(data)) {
    return null;
  }

  const rows = normalizeRows(data.rows);
  if (rows.length === 0) {
    return null;
  }

  const kind =
    data.kind === "bar" ||
    data.kind === "line" ||
    data.kind === "area" ||
    data.kind === "pie"
      ? data.kind
      : "bar";
  const numericKey = firstNumericKey(rows);
  if (!numericKey) {
    return null;
  }

  const textKey = firstTextKey(rows) ?? Object.keys(rows[0] ?? {})[0] ?? numericKey;
  const xKey = typeof data.x_key === "string" && data.x_key ? data.x_key : textKey;
  const yKey = typeof data.y_key === "string" && data.y_key ? data.y_key : numericKey;
  const labelKey =
    typeof data.label_key === "string" && data.label_key ? data.label_key : xKey;
  const valueKey =
    typeof data.value_key === "string" && data.value_key ? data.value_key : yKey;

  return {
    kind,
    title:
      typeof data.title === "string" && data.title.trim()
        ? data.title.trim()
        : "Generated chart",
    summary:
      typeof data.summary === "string" && data.summary.trim()
        ? data.summary.trim()
        : undefined,
    rows,
    xKey,
    labelKey,
    valueKey,
    series: normalizeSeries(data.series, yKey),
  };
}

function getSeriesExtent(chart: NormalizedChart): { min: number; max: number } {
  const values = chart.rows.flatMap((row) =>
    chart.series
      .map((series) => toFiniteNumber(row[series.key]))
      .filter((value): value is number => value !== null),
  );

  if (values.length === 0) {
    return { min: 0, max: 1 };
  }

  const minValue = Math.min(0, ...values);
  const maxValue = Math.max(...values);
  if (minValue === maxValue) {
    return { min: 0, max: maxValue || 1 };
  }
  return { min: minValue, max: maxValue };
}

function renderBottomLabels(chart: NormalizedChart, width: number, plotY: number, plotWidth: number) {
  const maxLabels = 6;
  const step = Math.max(1, Math.ceil(chart.rows.length / maxLabels));
  return chart.rows.map((row, index) => {
    if (index % step !== 0 && index !== chart.rows.length - 1) {
      return null;
    }
    const x = chart.rows.length === 1 ? width / 2 : 48 + (index / (chart.rows.length - 1)) * plotWidth;
    return (
      <text key={`${index}-${row[chart.xKey]}`} x={x} y={plotY + 22} textAnchor="middle">
        {String(row[chart.xKey] ?? "")}
      </text>
    );
  });
}

function CartesianChart({ chart }: { chart: NormalizedChart }) {
  const width = 720;
  const height = 280;
  const left = 48;
  const right = 18;
  const top = 18;
  const bottom = 46;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const plotBottom = top + plotHeight;
  const { min, max } = getSeriesExtent(chart);
  const valueToY = (value: number) => plotBottom - ((value - min) / (max - min || 1)) * plotHeight;
  const indexToX = (index: number, offset = 0) => {
    if (chart.rows.length === 1) {
      return left + plotWidth / 2 + offset;
    }
    return left + (index / (chart.rows.length - 1)) * plotWidth + offset;
  };
  const zeroY = valueToY(0);
  const ticks = [0, 0.5, 1].map((ratio) => min + (max - min) * ratio);
  const barGroupWidth = Math.max(12, plotWidth / Math.max(1, chart.rows.length));
  const barWidth = Math.min(38, (barGroupWidth * 0.72) / chart.series.length);

  return (
    <svg className="aaui-chart__svg" viewBox={`0 0 ${width} ${height}`} role="img">
      <g className="aaui-chart__grid">
        {ticks.map((tick) => {
          const y = valueToY(tick);
          return (
            <g key={tick}>
              <line x1={left} x2={width - right} y1={y} y2={y} />
              <text x={left - 10} y={y + 4} textAnchor="end">
                {formatValue(tick)}
              </text>
            </g>
          );
        })}
      </g>
      <line className="aaui-chart__axis" x1={left} x2={width - right} y1={plotBottom} y2={plotBottom} />
      <line className="aaui-chart__axis" x1={left} x2={left} y1={top} y2={plotBottom} />

      {chart.kind === "bar" ? (
        <g>
          {chart.rows.flatMap((row, rowIndex) =>
            chart.series.map((series, seriesIndex) => {
              const value = toFiniteNumber(row[series.key]) ?? 0;
              const x =
                indexToX(rowIndex) -
                (barWidth * chart.series.length) / 2 +
                seriesIndex * barWidth;
              const y = valueToY(Math.max(0, value));
              const heightValue = Math.max(1, Math.abs(valueToY(value) - zeroY));
              return (
                <rect
                  key={`${rowIndex}-${series.key}`}
                  x={x}
                  y={value >= 0 ? y : zeroY}
                  width={barWidth * 0.82}
                  height={heightValue}
                  rx="4"
                  fill={series.color}
                >
                  <title>{`${series.label}: ${formatValue(value)}`}</title>
                </rect>
              );
            }),
          )}
        </g>
      ) : (
        <g>
          {chart.series.map((series) => {
            const points = chart.rows
              .map((row, index) => {
                const value = toFiniteNumber(row[series.key]);
                if (value === null) {
                  return null;
                }
                return [indexToX(index), valueToY(value)] as const;
              })
              .filter((point): point is readonly [number, number] => point !== null);
            const linePath = points
              .map(([x, y], index) => `${index === 0 ? "M" : "L"}${x},${y}`)
              .join(" ");
            const areaPath =
              points.length > 0
                ? `${linePath} L${points[points.length - 1][0]},${plotBottom} L${points[0][0]},${plotBottom} Z`
                : "";

            return (
              <g key={series.key}>
                {chart.kind === "area" ? (
                  <path className="aaui-chart__area" d={areaPath} fill={series.color} />
                ) : null}
                <path className="aaui-chart__line" d={linePath} stroke={series.color} />
                {points.map(([x, y], index) => (
                  <circle key={`${series.key}-${index}`} cx={x} cy={y} r="3" fill={series.color}>
                    <title>{`${series.label}: ${formatValue(toFiniteNumber(chart.rows[index][series.key]) ?? 0)}`}</title>
                  </circle>
                ))}
              </g>
            );
          })}
        </g>
      )}

      <g className="aaui-chart__labels">
        {renderBottomLabels(chart, width, plotBottom, plotWidth)}
      </g>
    </svg>
  );
}

function polarToCartesian(cx: number, cy: number, radius: number, angle: number) {
  const radians = ((angle - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

function describeArc(cx: number, cy: number, radius: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return [`M ${cx} ${cy}`, `L ${start.x} ${start.y}`, `A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`, "Z"].join(" ");
}

function PieChart({ chart }: { chart: NormalizedChart }) {
  const width = 720;
  const height = 280;
  const cx = 180;
  const cy = 140;
  const radius = 96;
  const slices = chart.rows
    .map((row, index) => ({
      label: String(row[chart.labelKey] ?? `Item ${index + 1}`),
      value: Math.max(0, toFiniteNumber(row[chart.valueKey]) ?? 0),
      color: CHART_COLORS[index % CHART_COLORS.length],
    }))
    .filter((slice) => slice.value > 0)
    .slice(0, 12);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0) || 1;
  let cursor = 0;

  return (
    <svg className="aaui-chart__svg" viewBox={`0 0 ${width} ${height}`} role="img">
      <g>
        {slices.map((slice) => {
          const start = cursor;
          const end = cursor + (slice.value / total) * 360;
          cursor = end;
          return (
            <path key={slice.label} d={describeArc(cx, cy, radius, start, end)} fill={slice.color}>
              <title>{`${slice.label}: ${formatValue(slice.value)}`}</title>
            </path>
          );
        })}
      </g>
      <g className="aaui-chart__legend" transform="translate(330 54)">
        {slices.map((slice, index) => (
          <g key={slice.label} transform={`translate(0 ${index * 24})`}>
            <rect width="12" height="12" rx="3" fill={slice.color} />
            <text x="20" y="11">
              {slice.label} · {formatValue(slice.value)}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}

export function AssistantAgentChartRenderer({ data }: AssistantAgentRendererProps) {
  const chart = normalizeChart(data);

  if (!chart) {
    return (
      <section className="aaui-chart aaui-chart--empty">
        <strong>Chart unavailable</strong>
        <p>The assistant did not provide enough structured data to render a chart.</p>
      </section>
    );
  }

  return (
    <section className="aaui-chart">
      <div className="aaui-chart__header">
        <div>
          <span className="aaui-chart__kind">{chart.kind}</span>
          <h3>{chart.title}</h3>
          {chart.summary ? <p>{chart.summary}</p> : null}
        </div>
      </div>
      <div className="aaui-chart__body">
        {chart.kind === "pie" ? <PieChart chart={chart} /> : <CartesianChart chart={chart} />}
      </div>
      {chart.kind !== "pie" && chart.series.length > 1 ? (
        <div className="aaui-chart__legend-list">
          {chart.series.map((series) => (
            <span key={series.key}>
              <i style={{ backgroundColor: series.color }} />
              {series.label}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
