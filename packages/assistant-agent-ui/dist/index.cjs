"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  AssistantAgentChartRenderer: () => AssistantAgentChartRenderer,
  AssistantAgentProvider: () => AssistantAgentProvider,
  AssistantAgentThread: () => AssistantAgentThread,
  AssistantAgentWidget: () => AssistantAgentWidget,
  useAssistantAgent: () => useAssistantAgent,
  useAssistantAgentPageContext: () => useAssistantAgentPageContext
});
module.exports = __toCommonJS(index_exports);

// src/assistant-agent-provider.tsx
var import_react3 = require("@assistant-ui/core/react");
var import_react4 = require("@assistant-ui/react");
var import_react_langgraph = require("@assistant-ui/react-langgraph");
var import_langgraph_sdk = require("@langchain/langgraph-sdk");
var import_assistant_stream = require("assistant-stream");
var import_react5 = require("react");

// src/assistant-agent-context.tsx
var import_react = require("react");
var AssistantAgentContext = (0, import_react.createContext)(null);
function useAssistantAgent() {
  const context = (0, import_react.useContext)(AssistantAgentContext);
  if (!context) {
    throw new Error("useAssistantAgent must be used within an AssistantAgentProvider.");
  }
  return context;
}

// src/chart-renderer.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var CHART_COLORS = [
  "#2563eb",
  "#16a34a",
  "#f97316",
  "#dc2626",
  "#7c3aed",
  "#0891b2"
];
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function toFiniteNumber(value) {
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
function formatValue(value) {
  const absolute = Math.abs(value);
  if (absolute >= 1e6) {
    return `${(value / 1e6).toFixed(1)}M`;
  }
  if (absolute >= 1e3) {
    return `${(value / 1e3).toFixed(1)}K`;
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}
function normalizeRows(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isRecord).map((row) => {
    const next = {};
    for (const [key, rawValue] of Object.entries(row)) {
      if (typeof rawValue === "string" || typeof rawValue === "number" || rawValue === null) {
        next[key] = rawValue;
      }
    }
    return next;
  }).filter((row) => Object.keys(row).length > 0).slice(0, 80);
}
function normalizeSeries(value, fallbackKey) {
  const rawSeries = Array.isArray(value) ? value : [fallbackKey];
  const series = rawSeries.map((item, index) => {
    if (typeof item === "string" && item.trim()) {
      return {
        key: item.trim(),
        label: item.trim(),
        color: CHART_COLORS[index % CHART_COLORS.length]
      };
    }
    if (isRecord(item) && typeof item.key === "string" && item.key.trim()) {
      return {
        key: item.key.trim(),
        label: typeof item.label === "string" && item.label.trim() ? item.label.trim() : item.key.trim(),
        color: typeof item.color === "string" && item.color.trim() ? item.color.trim() : CHART_COLORS[index % CHART_COLORS.length]
      };
    }
    return null;
  }).filter((item) => item !== null);
  if (series.length > 0) {
    return series.slice(0, 6);
  }
  return [{ key: fallbackKey, label: fallbackKey, color: CHART_COLORS[0] }];
}
function firstNumericKey(rows) {
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return keys.find((key) => rows.some((row) => toFiniteNumber(row[key]) !== null)) ?? null;
}
function firstTextKey(rows) {
  const keys = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  return keys.find((key) => rows.some((row) => typeof row[key] === "string")) ?? null;
}
function normalizeChart(data) {
  if (!isRecord(data)) {
    return null;
  }
  const rows = normalizeRows(data.rows);
  if (rows.length === 0) {
    return null;
  }
  const kind = data.kind === "bar" || data.kind === "line" || data.kind === "area" || data.kind === "pie" ? data.kind : "bar";
  const numericKey = firstNumericKey(rows);
  if (!numericKey) {
    return null;
  }
  const textKey = firstTextKey(rows) ?? Object.keys(rows[0] ?? {})[0] ?? numericKey;
  const xKey = typeof data.x_key === "string" && data.x_key ? data.x_key : textKey;
  const yKey = typeof data.y_key === "string" && data.y_key ? data.y_key : numericKey;
  const labelKey = typeof data.label_key === "string" && data.label_key ? data.label_key : xKey;
  const valueKey = typeof data.value_key === "string" && data.value_key ? data.value_key : yKey;
  return {
    kind,
    title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : "Generated chart",
    summary: typeof data.summary === "string" && data.summary.trim() ? data.summary.trim() : void 0,
    rows,
    xKey,
    labelKey,
    valueKey,
    series: normalizeSeries(data.series, yKey)
  };
}
function getSeriesExtent(chart) {
  const values = chart.rows.flatMap(
    (row) => chart.series.map((series) => toFiniteNumber(row[series.key])).filter((value) => value !== null)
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
function renderBottomLabels(chart, width, plotY, plotWidth) {
  const maxLabels = 6;
  const step = Math.max(1, Math.ceil(chart.rows.length / maxLabels));
  return chart.rows.map((row, index) => {
    if (index % step !== 0 && index !== chart.rows.length - 1) {
      return null;
    }
    const x = chart.rows.length === 1 ? width / 2 : 48 + index / (chart.rows.length - 1) * plotWidth;
    return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("text", { x, y: plotY + 22, textAnchor: "middle", children: String(row[chart.xKey] ?? "") }, `${index}-${row[chart.xKey]}`);
  });
}
function CartesianChart({ chart }) {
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
  const valueToY = (value) => plotBottom - (value - min) / (max - min || 1) * plotHeight;
  const indexToX = (index, offset = 0) => {
    if (chart.rows.length === 1) {
      return left + plotWidth / 2 + offset;
    }
    return left + index / (chart.rows.length - 1) * plotWidth + offset;
  };
  const zeroY = valueToY(0);
  const ticks = [0, 0.5, 1].map((ratio) => min + (max - min) * ratio);
  const barGroupWidth = Math.max(12, plotWidth / Math.max(1, chart.rows.length));
  const barWidth = Math.min(38, barGroupWidth * 0.72 / chart.series.length);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { className: "aaui-chart__svg", viewBox: `0 0 ${width} ${height}`, role: "img", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("g", { className: "aaui-chart__grid", children: ticks.map((tick) => {
      const y = valueToY(tick);
      return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("g", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("line", { x1: left, x2: width - right, y1: y, y2: y }),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("text", { x: left - 10, y: y + 4, textAnchor: "end", children: formatValue(tick) })
      ] }, tick);
    }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("line", { className: "aaui-chart__axis", x1: left, x2: width - right, y1: plotBottom, y2: plotBottom }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("line", { className: "aaui-chart__axis", x1: left, x2: left, y1: top, y2: plotBottom }),
    chart.kind === "bar" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("g", { children: chart.rows.flatMap(
      (row, rowIndex) => chart.series.map((series, seriesIndex) => {
        const value = toFiniteNumber(row[series.key]) ?? 0;
        const x = indexToX(rowIndex) - barWidth * chart.series.length / 2 + seriesIndex * barWidth;
        const y = valueToY(Math.max(0, value));
        const heightValue = Math.max(1, Math.abs(valueToY(value) - zeroY));
        return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "rect",
          {
            x,
            y: value >= 0 ? y : zeroY,
            width: barWidth * 0.82,
            height: heightValue,
            rx: "4",
            fill: series.color,
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("title", { children: `${series.label}: ${formatValue(value)}` })
          },
          `${rowIndex}-${series.key}`
        );
      })
    ) }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)("g", { children: chart.series.map((series) => {
      const points = chart.rows.map((row, index) => {
        const value = toFiniteNumber(row[series.key]);
        if (value === null) {
          return null;
        }
        return [indexToX(index), valueToY(value)];
      }).filter((point) => point !== null);
      const linePath = points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x},${y}`).join(" ");
      const areaPath = points.length > 0 ? `${linePath} L${points[points.length - 1][0]},${plotBottom} L${points[0][0]},${plotBottom} Z` : "";
      return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("g", { children: [
        chart.kind === "area" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { className: "aaui-chart__area", d: areaPath, fill: series.color }) : null,
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { className: "aaui-chart__line", d: linePath, stroke: series.color }),
        points.map(([x, y], index) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("circle", { cx: x, cy: y, r: "3", fill: series.color, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("title", { children: `${series.label}: ${formatValue(toFiniteNumber(chart.rows[index][series.key]) ?? 0)}` }) }, `${series.key}-${index}`))
      ] }, series.key);
    }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("g", { className: "aaui-chart__labels", children: renderBottomLabels(chart, width, plotBottom, plotWidth) })
  ] });
}
function polarToCartesian(cx, cy, radius, angle) {
  const radians = (angle - 90) * Math.PI / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians)
  };
}
function describeArc(cx, cy, radius, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, radius, endAngle);
  const end = polarToCartesian(cx, cy, radius, startAngle);
  const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";
  return [`M ${cx} ${cy}`, `L ${start.x} ${start.y}`, `A ${radius} ${radius} 0 ${largeArcFlag} 0 ${end.x} ${end.y}`, "Z"].join(" ");
}
function PieChart({ chart }) {
  const width = 720;
  const height = 280;
  const cx = 180;
  const cy = 140;
  const radius = 96;
  const slices = chart.rows.map((row, index) => ({
    label: String(row[chart.labelKey] ?? `Item ${index + 1}`),
    value: Math.max(0, toFiniteNumber(row[chart.valueKey]) ?? 0),
    color: CHART_COLORS[index % CHART_COLORS.length]
  })).filter((slice) => slice.value > 0).slice(0, 12);
  const total = slices.reduce((sum, slice) => sum + slice.value, 0) || 1;
  let cursor = 0;
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("svg", { className: "aaui-chart__svg", viewBox: `0 0 ${width} ${height}`, role: "img", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("g", { children: slices.map((slice) => {
      const start = cursor;
      const end = cursor + slice.value / total * 360;
      cursor = end;
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("path", { d: describeArc(cx, cy, radius, start, end), fill: slice.color, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("title", { children: `${slice.label}: ${formatValue(slice.value)}` }) }, slice.label);
    }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("g", { className: "aaui-chart__legend", transform: "translate(330 54)", children: slices.map((slice, index) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("g", { transform: `translate(0 ${index * 24})`, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("rect", { width: "12", height: "12", rx: "3", fill: slice.color }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("text", { x: "20", y: "11", children: [
        slice.label,
        " \xB7 ",
        formatValue(slice.value)
      ] })
    ] }, slice.label)) })
  ] });
}
function AssistantAgentChartRenderer({ data }) {
  const chart = normalizeChart(data);
  if (!chart) {
    return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "aaui-chart aaui-chart--empty", children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("strong", { children: "Chart unavailable" }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: "The assistant did not provide enough structured data to render a chart." })
    ] });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", { className: "aaui-chart", children: [
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "aaui-chart__header", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", { className: "aaui-chart__kind", children: chart.kind }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("h3", { children: chart.title }),
      chart.summary ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", { children: chart.summary }) : null
    ] }) }),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "aaui-chart__body", children: chart.kind === "pie" ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PieChart, { chart }) : /* @__PURE__ */ (0, import_jsx_runtime.jsx)(CartesianChart, { chart }) }),
    chart.kind !== "pie" && chart.series.length > 1 ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "aaui-chart__legend-list", children: chart.series.map((series) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("i", { style: { backgroundColor: series.color } }),
      series.label
    ] }, series.key)) }) : null
  ] });
}

// src/langgraph-stream-reconciler.ts
var AI_MESSAGE_TYPES = /* @__PURE__ */ new Set([
  "ai",
  "aimessage",
  "aimessagechunk",
  "assistant"
]);
var STREAM_IDENTITY_METADATA_KEYS = [
  "langgraph_checkpoint_ns",
  "checkpoint_ns",
  "langgraph_step",
  "langgraph_node",
  "langgraph_task_idx"
];
function asRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
}
function nonEmptyString(value) {
  return typeof value === "string" && value.length > 0 ? value : void 0;
}
function isAssistantMessage(message) {
  for (const value of [message.type, message.role]) {
    if (typeof value !== "string") {
      continue;
    }
    const normalized = value.toLowerCase().replace(/[^a-z]/g, "");
    if (AI_MESSAGE_TYPES.has(normalized)) {
      return true;
    }
  }
  return false;
}
function textFromContent(content) {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return "";
  }
  return content.map((part) => {
    const record = asRecord(part);
    if (!record) {
      return "";
    }
    const type = record.type;
    if (type !== "text" && type !== "text_delta" && type !== "output_text") {
      return "";
    }
    return typeof record.text === "string" ? record.text : "";
  }).join("");
}
function addToolCallId(target, value) {
  const id = nonEmptyString(value);
  if (id) {
    target.add(id);
  }
}
function toolCallIdsFromMessage(message) {
  const result = /* @__PURE__ */ new Set();
  for (const key of ["tool_calls", "tool_call_chunks"]) {
    const calls = message[key];
    if (!Array.isArray(calls)) {
      continue;
    }
    for (const call of calls) {
      const record = asRecord(call);
      if (record) {
        addToolCallId(result, record.id);
      }
    }
  }
  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      const record = asRecord(part);
      if (!record) {
        continue;
      }
      if (record.type === "function_call") {
        addToolCallId(result, record.call_id ?? record.id);
      } else if (record.type === "tool_use") {
        addToolCallId(result, record.id);
      }
    }
  }
  return result;
}
function eventParts(event) {
  const separator = event.indexOf("|");
  if (separator === -1) {
    return { type: event, namespace: void 0 };
  }
  return {
    type: event.slice(0, separator),
    namespace: event.slice(separator + 1)
  };
}
function logicalStreamKey(metadata, namespace) {
  if (!metadata) {
    return namespace ? JSON.stringify([namespace]) : void 0;
  }
  const identity = STREAM_IDENTITY_METADATA_KEYS.map((key) => metadata[key]);
  if (!namespace && identity.every((value) => value === void 0)) {
    return void 0;
  }
  return JSON.stringify([namespace ?? null, ...identity]);
}
function createState() {
  const randomId = globalThis.crypto?.randomUUID?.();
  return {
    byId: /* @__PURE__ */ new Map(),
    byLogicalKey: /* @__PURE__ */ new Map(),
    records: [],
    nextOrder: 0,
    syntheticPrefix: randomId ?? Math.random().toString(36).slice(2)
  };
}
function createStreamRecord(state, id, logicalKey) {
  const order = state.nextOrder++;
  const record = {
    canonicalId: id ?? `aaui-stream-${state.syntheticPrefix}-${order + 1}`,
    ids: /* @__PURE__ */ new Set(),
    order,
    text: "",
    toolCallIds: /* @__PURE__ */ new Set(),
    finished: false
  };
  state.records.push(record);
  if (logicalKey) {
    state.byLogicalKey.set(logicalKey, record);
  }
  return record;
}
function registerMessageId(state, record, id) {
  if (!id) {
    return;
  }
  record.ids.add(id);
  state.byId.set(id, record);
}
function recordForStreamChunk(state, message, metadata, namespace) {
  const id = nonEmptyString(message.id);
  const logicalKey = logicalStreamKey(metadata, namespace);
  const recordById = id ? state.byId.get(id) : void 0;
  if (recordById) {
    return recordById;
  }
  const recordByLogicalKey = logicalKey ? state.byLogicalKey.get(logicalKey) : void 0;
  if (recordByLogicalKey && !recordByLogicalKey.finished) {
    registerMessageId(state, recordByLogicalKey, id);
    return recordByLogicalKey;
  }
  const record = createStreamRecord(state, id, logicalKey);
  registerMessageId(state, record, id);
  registerMessageId(state, record, record.canonicalId);
  return record;
}
function addStreamChunk(record, message) {
  record.text += textFromContent(message.content);
  for (const id of toolCallIdsFromMessage(message)) {
    record.toolCallIds.add(id);
  }
  record.finished = message.chunk_position === "last";
}
function latestRecord(records) {
  return records.reduce(
    (latest, record) => !latest || record.order > latest.order ? record : latest,
    void 0
  );
}
function matchingStreamRecord(state, message, maxOrder = Number.POSITIVE_INFINITY) {
  const id = nonEmptyString(message.id);
  if (id) {
    const byId = state.byId.get(id);
    if (byId) {
      return byId;
    }
  }
  const text = textFromContent(message.content);
  if (text) {
    const match = latestRecord(
      state.records.filter(
        (record) => record.order < maxOrder && record.text.length > 0 && record.text === text
      )
    );
    if (match) {
      return match;
    }
  }
  const toolCallIds = toolCallIdsFromMessage(message);
  if (toolCallIds.size > 0) {
    return latestRecord(
      state.records.filter(
        (record) => record.order < maxOrder && [...toolCallIds].some(
          (toolCallId) => record.toolCallIds.has(toolCallId)
        )
      )
    );
  }
  return void 0;
}
function uniqueEmptyInProgressRecord(state, maxOrder) {
  const candidates = state.records.filter(
    (record) => record.order < maxOrder && !record.finished && record.text.length === 0 && record.toolCallIds.size === 0
  );
  return candidates.length === 1 ? candidates[0] : void 0;
}
function setMessageSnapshot(record, message, finished) {
  const text = textFromContent(message.content);
  if (text) {
    record.text = text;
  }
  for (const id of toolCallIdsFromMessage(message)) {
    record.toolCallIds.add(id);
  }
  record.finished || (record.finished = finished);
}
function reconcileSnapshotMessage(state, value, finished, maxMatchingOrder) {
  const message = asRecord(value);
  if (!message || !isAssistantMessage(message)) {
    return value;
  }
  const originalId = nonEmptyString(message.id);
  const record = matchingStreamRecord(state, message, maxMatchingOrder) ?? (!finished ? uniqueEmptyInProgressRecord(state, maxMatchingOrder) : void 0) ?? createStreamRecord(state, originalId, void 0);
  registerMessageId(state, record, originalId);
  registerMessageId(state, record, record.canonicalId);
  setMessageSnapshot(record, message, finished);
  if (originalId === record.canonicalId) {
    return value;
  }
  return {
    ...message,
    id: record.canonicalId
  };
}
function reconcileSnapshotArray(state, messages, finished) {
  const maxMatchingOrder = state.nextOrder;
  let changed = false;
  const reconciled = messages.map((message) => {
    const next = reconcileSnapshotMessage(
      state,
      message,
      finished,
      maxMatchingOrder
    );
    changed || (changed = next !== message);
    return next;
  });
  return { messages: reconciled, changed };
}
function reconcileCompletedMessage(state, value) {
  const message = asRecord(value);
  if (!message || !isAssistantMessage(message)) {
    return value;
  }
  const record = matchingStreamRecord(state, message);
  if (!record) {
    return value;
  }
  const originalId = nonEmptyString(message.id);
  registerMessageId(state, record, originalId);
  setMessageSnapshot(record, message, true);
  if (originalId === record.canonicalId) {
    return value;
  }
  return {
    ...message,
    id: record.canonicalId
  };
}
function reconcileMessageArray(state, messages) {
  let changed = false;
  const reconciled = messages.map((message) => {
    const next = reconcileCompletedMessage(state, message);
    changed || (changed = next !== message);
    return next;
  });
  return { messages: reconciled, changed };
}
function reconcileStatePayload(state, value, includeNestedUpdates) {
  const payload = asRecord(value);
  if (!payload) {
    return value;
  }
  let changed = false;
  let result = payload;
  if (Array.isArray(payload.messages)) {
    const reconciled = reconcileMessageArray(state, payload.messages);
    if (reconciled.changed) {
      result = { ...result, messages: reconciled.messages };
      changed = true;
    }
  }
  if (includeNestedUpdates) {
    for (const [key, nestedValue] of Object.entries(payload)) {
      const nested = asRecord(nestedValue);
      if (!nested || !Array.isArray(nested.messages)) {
        continue;
      }
      const reconciled = reconcileMessageArray(state, nested.messages);
      if (!reconciled.changed) {
        continue;
      }
      if (!changed) {
        result = { ...result };
        changed = true;
      }
      result[key] = { ...nested, messages: reconciled.messages };
    }
  }
  return changed ? result : value;
}
function reconcileStreamEvent(state, event) {
  const { type, namespace } = eventParts(event.event);
  if (type === "messages" && Array.isArray(event.data)) {
    const message = asRecord(event.data[0]);
    const metadata = asRecord(event.data[1]);
    if (!message || !isAssistantMessage(message)) {
      return event;
    }
    const record = recordForStreamChunk(state, message, metadata, namespace);
    addStreamChunk(record, message);
    if (message.id === record.canonicalId) {
      return event;
    }
    return {
      ...event,
      data: [{ ...message, id: record.canonicalId }, ...event.data.slice(1)]
    };
  }
  if ((type === "messages/partial" || type === "messages/complete") && Array.isArray(event.data)) {
    const reconciled = reconcileSnapshotArray(
      state,
      event.data,
      type === "messages/complete"
    );
    return reconciled.changed ? { ...event, data: reconciled.messages } : event;
  }
  if (type === "updates" && !namespace) {
    const data = reconcileStatePayload(state, event.data, true);
    return data === event.data ? event : { ...event, data };
  }
  if (type === "values" && !namespace) {
    const data = reconcileStatePayload(state, event.data, false);
    return data === event.data ? event : { ...event, data };
  }
  return event;
}
async function* reconcileLangGraphStream(source) {
  const state = createState();
  for await (const event of source) {
    yield reconcileStreamEvent(state, event);
  }
}

// src/page-context.tsx
var import_react2 = require("react");
var AssistantAgentPageContextRegistryContext = (0, import_react2.createContext)(null);
function isPlainRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function truncate(value, maxChars) {
  return value.length > maxChars ? `${value.slice(0, maxChars)}...` : value;
}
function getSelectedText() {
  if (typeof window === "undefined") {
    return null;
  }
  const selected = window.getSelection()?.toString().trim();
  return selected || null;
}
function getBrowserPageContext() {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {};
  }
  return {
    browser: {
      url: window.location.href,
      path: window.location.pathname,
      title: document.title,
      selected_text: getSelectedText(),
      locale: window.navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight
      }
    }
  };
}
function isVisibleElement(element) {
  if (!(element instanceof HTMLElement)) {
    return false;
  }
  const style = window.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") {
    return false;
  }
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}
function getDomPageContext(options) {
  if (!options) {
    return {};
  }
  if (typeof window === "undefined" || typeof document === "undefined") {
    return {};
  }
  const selectors = options.selectors?.length ? options.selectors : ["[data-ai-context]"];
  const maxChars = options.max_text_chars ?? 3e3;
  const regions = [];
  let remaining = maxChars;
  for (const selector of selectors) {
    if (remaining <= 0) {
      break;
    }
    for (const element of Array.from(document.querySelectorAll(selector))) {
      if (remaining <= 0) {
        break;
      }
      if (!isVisibleElement(element)) {
        continue;
      }
      const text = element.textContent?.replace(/\s+/g, " ").trim();
      if (!text) {
        continue;
      }
      const nextText = truncate(text, remaining);
      const name = element.getAttribute("data-ai-context") ?? void 0;
      regions.push({ selector, ...name ? { name } : {}, text: nextText });
      remaining -= nextText.length;
    }
  }
  return regions.length > 0 ? { dom: { regions } } : {};
}
async function resolveRegisteredPageContext(resolvers) {
  const pageContext = {};
  for (const [key, resolver] of resolvers) {
    const value = await resolver();
    if (isPlainRecord(value)) {
      pageContext[key] = value;
    }
  }
  return pageContext;
}
function createPageContextRegistry(resolversRef) {
  return {
    register_page_context: (key, resolver) => {
      resolversRef.current.set(key, resolver);
      return () => {
        if (resolversRef.current.get(key) === resolver) {
          resolversRef.current.delete(key);
        }
      };
    }
  };
}
function useAssistantAgentPageContext(key, resolver, _deps) {
  const registry = (0, import_react2.useContext)(AssistantAgentPageContextRegistryContext);
  const resolverRef = (0, import_react2.useRef)(resolver);
  resolverRef.current = resolver;
  (0, import_react2.useEffect)(() => {
    if (!registry) {
      throw new Error(
        "useAssistantAgentPageContext must be used within an AssistantAgentProvider."
      );
    }
    return registry.register_page_context(key, () => resolverRef.current());
  }, [key, registry]);
}
function usePageContextRegistryValue(resolversRef) {
  return (0, import_react2.useMemo)(
    () => createPageContextRegistry(resolversRef),
    [resolversRef]
  );
}
function buildPageContextInput(input) {
  return {
    deployment_url: input.deployment_url,
    assistant_id: input.assistant_id,
    thread_id: input.thread_id ?? null
  };
}

// src/assistant-agent-provider.tsx
var import_jsx_runtime2 = require("react/jsx-runtime");
var DEFAULT_INTERRUPT_ACTIONS = [
  {
    id: "approve",
    label: "Approve",
    resume_value: { decisions: [{ type: "approve" }] }
  }
];
var BUILT_IN_RENDERERS = {
  chart: AssistantAgentChartRenderer
};
var THREAD_LIST_LIMIT = 50;
var THREAD_METADATA_ARCHIVED_KEY = "aaui_archived";
var THREAD_METADATA_TITLE_KEY = "title";
var TOOL_DISPLAY_MODE_HEADER = "x-tool-display-mode";
function hasKeys(value) {
  return Object.keys(value).length > 0;
}
function normalizeToolDisplayMode(value) {
  if (value === "raw" || value === "summary" || value === "hidden") {
    return value;
  }
  return value == null ? "raw" : "summary";
}
function asRecord2(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
}
function firstString(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }
  return void 0;
}
function textFromUnknown(value, seen = /* @__PURE__ */ new WeakSet(), depth = 0) {
  if (typeof value === "string") {
    return value;
  }
  if (value === null || value === void 0 || depth > 8) {
    return void 0;
  }
  if (Array.isArray(value)) {
    if (seen.has(value)) {
      return void 0;
    }
    seen.add(value);
    const text = value.map((item) => textFromUnknown(item, seen, depth + 1)).filter((item) => Boolean(item)).join(" ");
    return text || void 0;
  }
  const record = asRecord2(value);
  if (!hasKeys(record)) {
    return void 0;
  }
  if (seen.has(value)) {
    return void 0;
  }
  seen.add(value);
  return firstString(record.text, record.content) ?? textFromUnknown(record.content, seen, depth + 1);
}
function compactThreadTitle(text) {
  const normalized = text?.replace(/<thought>[\s\S]*?<\/thought>/gi, " ").replace(/\s+/g, " ").trim();
  if (!normalized) {
    return void 0;
  }
  return normalized.length > 64 ? `${normalized.slice(0, 61).trim()}...` : normalized;
}
function getThreadTitle(thread) {
  const metadata = asRecord2(thread.metadata);
  const extracted = asRecord2(thread.extracted);
  return compactThreadTitle(
    firstString(
      metadata[THREAD_METADATA_TITLE_KEY],
      textFromUnknown(extracted.first_message),
      textFromUnknown(extracted.last_message)
    )
  );
}
function getTitleFromThreadMessages(messages) {
  for (const message of messages) {
    const record = asRecord2(message);
    if (record.role !== "user") {
      continue;
    }
    const title = compactThreadTitle(textFromUnknown(record.content));
    if (title) {
      return title;
    }
  }
  return "New thread";
}
function getThreadMetadataBase(current) {
  const metadata = {};
  const databaseId = current.run_context?.database_id;
  if (typeof databaseId === "string" && databaseId.trim()) {
    metadata.database_id = databaseId.trim();
  }
  return metadata;
}
async function updateThreadMetadata(client, threadId, metadataPatch) {
  const thread = await client.threads.get(threadId);
  await client.threads.update(threadId, {
    metadata: {
      ...asRecord2(thread.metadata),
      ...metadataPatch
    }
  });
}
function mergeHeaders(baseHeaders, resolvedHeaders) {
  const nextHeaders = {
    ...baseHeaders ?? {},
    ...resolvedHeaders ?? {}
  };
  return hasKeys(nextHeaders) ? nextHeaders : void 0;
}
function stripConfigurable(config) {
  if (!config) {
    return void 0;
  }
  const { configurable: _configurable, ...rest } = config;
  return hasKeys(rest) ? rest : void 0;
}
function getThreadMessages(values) {
  return Array.isArray(values.messages) ? values.messages : [];
}
function getThreadUiMessages(values) {
  return Array.isArray(values.ui) ? values.ui : [];
}
function isAbortSignalConfig(value) {
  return typeof value === "object" && value !== null && "signal" in value && value.signal instanceof AbortSignal;
}
function InitialThreadSync({ thread_id }) {
  const aui = (0, import_react4.useAui)();
  const didSyncRef = (0, import_react5.useRef)(false);
  (0, import_react5.useEffect)(() => {
    if (didSyncRef.current || !thread_id) {
      return;
    }
    didSyncRef.current = true;
    void aui.threads().switchToThread(thread_id);
  }, [aui, thread_id]);
  return null;
}
function ThreadListReloadOnConfigChange({
  assistant_id,
  deployment_url,
  headers,
  resolve_headers,
  run_context
}) {
  const aui = (0, import_react4.useAui)();
  (0, import_react5.useEffect)(() => {
    void aui.threads().reload();
  }, [aui, assistant_id, deployment_url, headers, resolve_headers, run_context]);
  return null;
}
function AssistantAgentProvider({
  children,
  deployment_url,
  assistant_id,
  headers,
  resolve_headers,
  initial_thread_id = null,
  run_context,
  run_config,
  auto_page_context = true,
  dom_context,
  resolve_page_context,
  renderers,
  interrupt_actions
}) {
  const pageContextResolversRef = (0, import_react5.useRef)(
    /* @__PURE__ */ new Map()
  );
  const pageContextRegistry = usePageContextRegistryValue(pageContextResolversRef);
  const propsRef = (0, import_react5.useRef)({
    deployment_url,
    assistant_id,
    headers,
    resolve_headers,
    run_context,
    run_config,
    auto_page_context,
    dom_context,
    resolve_page_context
  });
  (0, import_react5.useEffect)(() => {
    propsRef.current = {
      deployment_url,
      assistant_id,
      headers,
      resolve_headers,
      run_context,
      run_config,
      auto_page_context,
      dom_context,
      resolve_page_context
    };
  }, [
    deployment_url,
    assistant_id,
    headers,
    resolve_headers,
    run_context,
    run_config,
    auto_page_context,
    dom_context,
    resolve_page_context
  ]);
  const resolveRequestHeaders = (0, import_react5.useCallback)(
    async (input) => {
      const current = propsRef.current;
      const resolvedHeaders = await current.resolve_headers?.(
        buildPageContextInput(input)
      );
      return {
        ...mergeHeaders(current.headers, resolvedHeaders) ?? {},
        [TOOL_DISPLAY_MODE_HEADER]: normalizeToolDisplayMode(
          current.run_context?.tool_display_mode
        )
      };
    },
    []
  );
  const createClient = (0, import_react5.useCallback)(
    async (thread_id) => {
      const current = propsRef.current;
      return new import_langgraph_sdk.Client({
        apiUrl: current.deployment_url,
        defaultHeaders: await resolveRequestHeaders({
          deployment_url: current.deployment_url,
          assistant_id: current.assistant_id,
          thread_id
        })
      });
    },
    [resolveRequestHeaders]
  );
  const resolveCurrentPageContext = (0, import_react5.useCallback)(
    async (input) => {
      const current = propsRef.current;
      const pageContext = {};
      if (current.auto_page_context) {
        Object.assign(pageContext, getBrowserPageContext());
      }
      Object.assign(pageContext, getDomPageContext(current.dom_context));
      Object.assign(
        pageContext,
        await resolveRegisteredPageContext(pageContextResolversRef.current)
      );
      const requestInput = buildPageContextInput({
        deployment_url: input?.deployment_url ?? current.deployment_url,
        assistant_id: input?.assistant_id ?? current.assistant_id,
        thread_id: input?.thread_id ?? null
      });
      const resolvedPageContext = await current.resolve_page_context?.(
        requestInput
      );
      if (resolvedPageContext) {
        Object.assign(pageContext, resolvedPageContext);
      }
      return pageContext;
    },
    []
  );
  const resolveLangGraphContext = (0, import_react5.useCallback)(
    async (thread_id) => {
      const current = propsRef.current;
      const pageContext = await resolveCurrentPageContext({
        deployment_url: current.deployment_url,
        assistant_id: current.assistant_id,
        thread_id
      });
      const context = {
        ...current.run_context ?? {},
        tool_display_mode: normalizeToolDisplayMode(
          current.run_context?.tool_display_mode
        )
      };
      if (hasKeys(pageContext)) {
        context.page_context = pageContext;
      }
      return hasKeys(context) ? context : void 0;
    },
    [resolveCurrentPageContext]
  );
  const mergedRenderers = (0, import_react5.useMemo)(
    () => ({
      ...BUILT_IN_RENDERERS,
      ...renderers ?? {}
    }),
    [renderers]
  );
  const stream = (0, import_react5.useCallback)(
    async (messages, config) => {
      const current = propsRef.current;
      const { externalId } = await config.initialize();
      if (!externalId) {
        throw new Error("Thread has not been initialized.");
      }
      const client = await createClient(externalId);
      const safeRunConfig = stripConfigurable(current.run_config);
      const context = await resolveLangGraphContext(externalId);
      const payload = {
        input: messages.length ? { messages } : null,
        streamMode: ["messages", "updates", "custom"],
        signal: config.abortSignal,
        onDisconnect: "cancel",
        ...config.command != null && { command: config.command },
        ...safeRunConfig && { config: safeRunConfig },
        ...context && { context }
      };
      return reconcileLangGraphStream(
        client.runs.stream(externalId, current.assistant_id, payload)
      );
    },
    [createClient, resolveLangGraphContext]
  );
  const threadListAdapter = (0, import_react5.useMemo)(
    () => ({
      list: async () => {
        const current = propsRef.current;
        const client = await createClient(null);
        const metadata = getThreadMetadataBase(current);
        const threads = await client.threads.search({
          ...hasKeys(metadata) ? { metadata } : {},
          limit: THREAD_LIST_LIMIT,
          sortBy: "updated_at",
          sortOrder: "desc",
          extract: {
            first_message: "values.messages[0].content",
            last_message: "values.messages[-1].content"
          }
        });
        return {
          threads: threads.map((thread) => {
            const metadata2 = asRecord2(thread.metadata);
            const archived = metadata2[THREAD_METADATA_ARCHIVED_KEY] === true;
            return {
              status: archived ? "archived" : "regular",
              remoteId: thread.thread_id,
              externalId: thread.thread_id,
              title: getThreadTitle(thread)
            };
          })
        };
      },
      initialize: async () => {
        const current = propsRef.current;
        const client = await createClient(null);
        const thread = await client.threads.create({
          metadata: getThreadMetadataBase(current)
        });
        return {
          remoteId: thread.thread_id,
          externalId: thread.thread_id
        };
      },
      rename: async (remoteId, newTitle) => {
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_TITLE_KEY]: newTitle
        });
      },
      archive: async (remoteId) => {
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_ARCHIVED_KEY]: true
        });
      },
      unarchive: async (remoteId) => {
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_ARCHIVED_KEY]: false
        });
      },
      delete: async (remoteId) => {
        const client = await createClient(remoteId);
        await client.threads.delete(remoteId);
      },
      generateTitle: async (remoteId, messages) => {
        const title = getTitleFromThreadMessages(messages);
        const client = await createClient(remoteId);
        await updateThreadMetadata(client, remoteId, {
          [THREAD_METADATA_TITLE_KEY]: title
        });
        return (0, import_assistant_stream.createAssistantStream)((controller) => {
          controller.appendText(title);
        });
      },
      fetch: async (threadId) => {
        const client = await createClient(threadId);
        const thread = await client.threads.get(
          threadId
        );
        const metadata = asRecord2(thread.metadata);
        const archived = metadata[THREAD_METADATA_ARCHIVED_KEY] === true;
        return {
          status: archived ? "archived" : "regular",
          remoteId: thread.thread_id,
          externalId: thread.thread_id,
          title: getThreadTitle(thread)
        };
      }
    }),
    [createClient]
  );
  const runtime = (0, import_react_langgraph.useLangGraphRuntime)({
    unstable_allowCancellation: true,
    stream,
    create: async () => {
      const current = propsRef.current;
      const client = await createClient(null);
      const thread = await client.threads.create({
        metadata: getThreadMetadataBase(current)
      });
      return { externalId: thread.thread_id };
    },
    load: async (threadId, config) => {
      const client = await createClient(threadId);
      const state = await client.threads.getState(
        threadId,
        void 0,
        isAbortSignalConfig(config) ? { signal: config.signal } : void 0
      );
      return {
        messages: getThreadMessages(state.values),
        interrupts: state.tasks[0]?.interrupts,
        uiMessages: getThreadUiMessages(state.values)
      };
    },
    delete: async (threadId) => {
      const client = await createClient(threadId);
      await client.threads.delete(threadId);
    },
    unstable_threadListAdapter: threadListAdapter,
    uiComponents: {
      renderers: Object.fromEntries(
        Object.entries(mergedRenderers).map(([name, Renderer]) => [
          name,
          ({ data, name: partName }) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
            Renderer,
            {
              type: typeof partName === "string" ? partName : name,
              data
            }
          )
        ])
      )
    }
  });
  const contextValue = (0, import_react5.useMemo)(
    () => ({
      deployment_url,
      assistant_id,
      tool_display_mode: normalizeToolDisplayMode(
        run_context?.tool_display_mode
      ),
      run_context,
      run_config,
      renderers: mergedRenderers,
      interrupt_actions: interrupt_actions ?? DEFAULT_INTERRUPT_ACTIONS,
      resolve_current_page_context: resolveCurrentPageContext
    }),
    [
      deployment_url,
      assistant_id,
      run_context?.tool_display_mode,
      run_context,
      run_config,
      mergedRenderers,
      interrupt_actions,
      resolveCurrentPageContext
    ]
  );
  return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(AssistantAgentPageContextRegistryContext.Provider, { value: pageContextRegistry, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(AssistantAgentContext.Provider, { value: contextValue, children: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_react3.AssistantRuntimeProvider, { runtime, children: [
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(InitialThreadSync, { thread_id: initial_thread_id }),
    /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
      ThreadListReloadOnConfigChange,
      {
        assistant_id,
        deployment_url,
        headers,
        resolve_headers,
        run_context
      }
    ),
    children
  ] }) }) });
}

// src/assistant-agent-thread.tsx
var import_react8 = require("@assistant-ui/react");
var import_react_langgraph2 = require("@assistant-ui/react-langgraph");
var import_react9 = require("react");

// src/assistant-markdown.tsx
var import_react_markdown = __toESM(require("react-markdown"), 1);
var import_remark_gfm = __toESM(require("remark-gfm"), 1);
var import_jsx_runtime3 = require("react/jsx-runtime");
var remarkPlugins = [import_remark_gfm.default];
function AssistantMarkdownText({
  children,
  className
}) {
  if (!children) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className, children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_react_markdown.default, { remarkPlugins, children }) });
}

// src/hidden-progress.ts
function normalizeHiddenProgressSummary(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return normalizeHiddenProgressSummary(
      value.summary
    );
  }
  if (typeof value !== "string") {
    return void 0;
  }
  const text = value.trim().replace(/\s+/g, " ");
  if (text.length < 3 || text.length > 96 || text.split(" ").length > 12 || !/^[A-Za-z][A-Za-z\s,.!?'’-]*$/.test(text)) {
    return void 0;
  }
  return text;
}
function getAssistantHiddenProgressLabel(parts, active) {
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index];
    if (part.type !== "tool-call") {
      continue;
    }
    const summary = normalizeHiddenProgressSummary(part.result) ?? normalizeHiddenProgressSummary(part.args);
    if (summary) {
      return summary;
    }
    if (part.isError === true || part.is_error === true) {
      return "Trying a different approach.";
    }
  }
  return active ? "Gathering relevant information." : "Analyzing the findings.";
}

// src/part-disclosure.tsx
var import_react6 = require("react");
var import_react7 = require("@assistant-ui/react");
var import_jsx_runtime4 = require("react/jsx-runtime");
var SCROLL_LOCK_DURATION_MS = 160;
function isAssistantDisclosureStatusActive(status) {
  return status?.type === "running" || status?.type === "requires-action";
}
function DisclosureIcon({ kind }) {
  if (kind === "tool") {
    return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
      "svg",
      {
        "aria-hidden": "true",
        className: "aaui-part-disclosure__icon",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: "2",
        strokeLinecap: "round",
        strokeLinejoin: "round",
        children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.2-3.2a6 6 0 0 1-7.8 7.8L7 20l-3-3 6.1-6.1a6 6 0 0 1 7.8-7.8Z" })
      }
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
    "svg",
    {
      "aria-hidden": "true",
      className: "aaui-part-disclosure__icon",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M12 3a6 6 0 0 0-4 10.5V17a2 2 0 0 0 2 2h4a2 2 0 0 0 2-2v-3.5A6 6 0 0 0 12 3Z" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M9.5 21h5" }),
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "M10 14h4" })
      ]
    }
  );
}
function ChevronIcon() {
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
    "svg",
    {
      "aria-hidden": "true",
      className: "aaui-part-disclosure__chevron",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      children: /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("path", { d: "m6 9 6 6 6-6" })
    }
  );
}
function AssistantDisclosure({
  kind,
  title,
  subtitle,
  active = false,
  highlighted = false,
  defaultOpen = false,
  showIcon = true,
  className,
  contentClassName,
  children
}) {
  const autoOpen = active || highlighted || defaultOpen;
  const [manualOpen, setManualOpen] = (0, import_react6.useState)(null);
  const disclosureRef = (0, import_react6.useRef)(null);
  const lockScroll = (0, import_react7.useScrollLock)(disclosureRef, SCROLL_LOCK_DURATION_MS);
  (0, import_react6.useEffect)(() => {
    if (active) {
      setManualOpen(null);
    }
  }, [active]);
  const open = manualOpen ?? autoOpen;
  const handleToggle = (0, import_react6.useCallback)(() => {
    if (open) {
      lockScroll();
    }
    setManualOpen(!open);
  }, [lockScroll, open]);
  const rootClassName = (0, import_react6.useMemo)(
    () => [
      "aaui-part-disclosure",
      `aaui-part-disclosure--${kind}`,
      open ? "aaui-part-disclosure--open" : "aaui-part-disclosure--closed",
      active ? "aaui-part-disclosure--active" : "",
      showIcon ? "" : "aaui-part-disclosure--no-icon",
      className ?? ""
    ].filter(Boolean).join(" "),
    [active, className, kind, open, showIcon]
  );
  return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
    "section",
    {
      ref: disclosureRef,
      className: rootClassName,
      "data-kind": kind,
      "data-state": open ? "open" : "closed",
      "data-active": active ? "true" : "false",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(
          "button",
          {
            type: "button",
            className: "aaui-part-disclosure__trigger",
            "aria-expanded": open,
            onClick: handleToggle,
            children: [
              showIcon ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(DisclosureIcon, { kind }) : null,
              /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("span", { className: "aaui-part-disclosure__label", children: [
                /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { children: title }),
                subtitle ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "aaui-part-disclosure__subtitle", children: subtitle }) : null
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(ChevronIcon, {})
            ]
          }
        ),
        open ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
          "div",
          {
            className: [
              "aaui-part-disclosure__content",
              contentClassName ?? ""
            ].filter(Boolean).join(" "),
            children
          }
        ) : null
      ]
    }
  );
}

// src/thought-blocks.ts
var THOUGHT_OPEN_TAG_PATTERN = /<(thought|think)\b[^>]*>/i;
var THOUGHT_CLOSE_TAG_PATTERN = /<\/(?:thought|think)>/i;
function splitAssistantThoughtBlocks(text) {
  const parts = [];
  let cursor = 0;
  while (cursor < text.length) {
    const remaining = text.slice(cursor);
    const openMatch = remaining.match(THOUGHT_OPEN_TAG_PATTERN);
    if (!openMatch || openMatch.index === void 0) {
      break;
    }
    const openStart = cursor + openMatch.index;
    const openEnd = openStart + openMatch[0].length;
    const before = text.slice(cursor, openStart).trim();
    if (before) {
      parts.push({ type: "text", text: before });
    }
    const afterOpen = text.slice(openEnd);
    const closeMatch = afterOpen.match(THOUGHT_CLOSE_TAG_PATTERN);
    if (!closeMatch || closeMatch.index === void 0) {
      parts.push({ type: "thought", text: afterOpen.trim() });
      cursor = text.length;
      break;
    }
    const closeStart = openEnd + closeMatch.index;
    const closeEnd = closeStart + closeMatch[0].length;
    const thought = text.slice(openEnd, closeStart).trim();
    if (thought) {
      parts.push({ type: "thought", text: thought });
    }
    cursor = closeEnd;
  }
  const after = text.slice(cursor).trim();
  if (after) {
    parts.push({ type: "text", text: after });
  }
  return parts.length > 0 ? parts : [{ type: "text", text }];
}

// src/assistant-agent-thread.tsx
var import_jsx_runtime5 = require("react/jsx-runtime");
function Icon({ name }) {
  const paths = {
    "arrow-down": ["M12 5v14", "M19 12l-7 7-7-7"],
    "arrow-left": ["M19 12H5", "M12 19l-7-7 7-7"],
    "arrow-right": ["M5 12h14", "M12 5l7 7-7 7"],
    check: ["M20 6 9 17l-5-5"],
    copy: ["M8 8h11v11H8z", "M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"],
    quote: ["M3 21c3 0 6-2 6-7V5H3v8h4c0 3-1 5-4 6v2Z", "M14 21c3 0 6-2 6-7V5h-6v8h4c0 3-1 5-4 6v2Z"],
    refresh: ["M21 12a9 9 0 1 1-2.64-6.36", "M21 3v6h-6"],
    send: ["M22 2 11 13", "M22 2 15 22l-4-9-9-4Z"],
    spark: ["M12 3l1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7Z", "M19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7Z"],
    square: ["M6 6h12v12H6z"],
    x: ["M18 6 6 18", "M6 6l12 12"]
  };
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    "svg",
    {
      "aria-hidden": "true",
      className: "aaui-primitives-icon",
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "2",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      children: paths[name].map((path) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: path }, path))
    }
  );
}
function stringifyData(value) {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
function hasThoughtBlocks(text) {
  if (!text) {
    return false;
  }
  return splitAssistantThoughtBlocks(text).some(
    (part) => part.type === "thought" && part.text.trim().length > 0
  );
}
function isAssistantWorkPart(part) {
  return part.type === "reasoning" || part.type === "tool-call" || part.type === "text" && hasThoughtBlocks(part.text);
}
function isAssistantWorkPartActive(part) {
  return isAssistantWorkPart(part) && isAssistantDisclosureStatusActive(part.status);
}
function formatWorkDuration(durationMs) {
  const totalSeconds = Math.max(1, Math.round(durationMs / 1e3));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds % 3600 / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}
function normalizeTimingDuration(duration) {
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) {
    return null;
  }
  return duration;
}
function useAssistantWorkDuration({
  active,
  hasWork
}) {
  const timing = (0, import_react8.useMessageTiming)();
  const messageId = (0, import_react8.useAuiState)((state) => state.message.id);
  const createdAtMs = (0, import_react8.useAuiState)((state) => {
    const value = state.message.createdAt;
    if (value instanceof Date) {
      return value.getTime();
    }
    if (typeof value === "string" || typeof value === "number") {
      const parsed = new Date(value).getTime();
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  });
  const metadataDurationMs = normalizeTimingDuration(timing?.totalStreamTime);
  const [fallbackStartMs, setFallbackStartMs] = (0, import_react9.useState)(null);
  const [fallbackEndMs, setFallbackEndMs] = (0, import_react9.useState)(null);
  const [nowMs, setNowMs] = (0, import_react9.useState)(() => Date.now());
  (0, import_react9.useEffect)(() => {
    setFallbackStartMs(null);
    setFallbackEndMs(null);
    setNowMs(Date.now());
  }, [messageId]);
  (0, import_react9.useEffect)(() => {
    if (!hasWork || metadataDurationMs !== null) {
      return;
    }
    if (active) {
      setFallbackStartMs((current) => current ?? createdAtMs ?? Date.now());
      setFallbackEndMs(null);
      return;
    }
    setFallbackEndMs((current) => {
      if (current !== null || fallbackStartMs === null) {
        return current;
      }
      return Date.now();
    });
  }, [active, createdAtMs, fallbackStartMs, hasWork, metadataDurationMs]);
  (0, import_react9.useEffect)(() => {
    if (!active || !hasWork || fallbackStartMs === null || metadataDurationMs !== null) {
      return;
    }
    const intervalId = window.setInterval(() => setNowMs(Date.now()), 1e3);
    return () => window.clearInterval(intervalId);
  }, [active, fallbackStartMs, hasWork, metadataDurationMs]);
  if (metadataDurationMs !== null) {
    return metadataDurationMs;
  }
  if (fallbackStartMs === null) {
    return null;
  }
  const endMs = fallbackEndMs ?? (active ? nowMs : Date.now());
  return Math.max(0, endMs - fallbackStartMs);
}
function getAssistantWorkLabel({
  active,
  durationMs
}) {
  if (durationMs === null) {
    return active ? "Working" : "Work details";
  }
  const duration = formatWorkDuration(durationMs);
  return active ? `Working for ${duration}` : `Worked for ${duration}`;
}
function findLastIndex(items, predicate) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(items[index], index)) {
      return index;
    }
  }
  return -1;
}
function firstString2(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value;
    }
  }
  return void 0;
}
function buildAssistantWorkSteps(parts) {
  const steps = [];
  parts.forEach((part, partIndex) => {
    const record = part;
    const active = isAssistantDisclosureStatusActive(part.status);
    if (part.type === "reasoning") {
      const content = typeof part.text === "string" ? part.text.trim() : "";
      if (content) {
        steps.push({
          id: `reasoning-${partIndex}`,
          kind: "reasoning",
          title: "Reasoning",
          statusLabel: active ? "Streaming" : void 0,
          active,
          error: false,
          content
        });
      }
      return;
    }
    if (part.type === "tool-call") {
      const isError = Boolean(record.isError ?? record.is_error);
      steps.push({
        id: `tool-${partIndex}`,
        kind: "tool",
        title: firstString2(record.toolName, record.tool_name, record.name) ?? "Tool call",
        statusLabel: isError ? "Error" : active ? "Running" : void 0,
        active,
        error: isError,
        content: stringifyData(record.result ?? record.args)
      });
      return;
    }
    if (part.type === "text" && part.text) {
      splitAssistantThoughtBlocks(part.text).forEach((thoughtPart, thoughtIndex) => {
        if (thoughtPart.type !== "thought") {
          return;
        }
        const content = thoughtPart.text.trim();
        if (!content) {
          return;
        }
        steps.push({
          id: `text-${partIndex}-thought-${thoughtIndex}`,
          kind: "reasoning",
          title: "Reasoning",
          statusLabel: active ? "Streaming" : void 0,
          active,
          error: false,
          content
        });
      });
    }
  });
  return steps;
}
function usePartGroupDisclosureState({
  startIndex,
  endIndex,
  type
}) {
  const parts = (0, import_react8.useAuiState)((state) => state.message.parts);
  const isLastMessage = (0, import_react8.useAuiState)((state) => state.message.isLast);
  const groupParts = parts.slice(startIndex, endIndex + 1);
  const active = groupParts.some(
    (part) => isAssistantDisclosureStatusActive(part.status)
  );
  const latestIndex = findLastIndex(parts, (part) => part.type === type);
  const highlighted = active || isLastMessage && latestIndex >= startIndex && latestIndex <= endIndex;
  return {
    active,
    highlighted,
    count: Math.max(0, endIndex - startIndex + 1)
  };
}
function AssistantTextPart({ text, status }) {
  const role = (0, import_react8.useAuiState)((state) => state.message.role);
  const parts = splitAssistantThoughtBlocks(text);
  const isLastMessage = (0, import_react8.useAuiState)((state) => state.message.isLast);
  const lastThoughtIndex = findLastIndex(
    parts,
    (part) => part.type === "thought"
  );
  if (role !== "assistant") {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-text", children: text });
  }
  if (parts.length === 1 && parts[0]?.type === "text") {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantMarkdownText, { className: "aaui-primitives-markdown", children: parts[0].text });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_jsx_runtime5.Fragment, { children: parts.map(
    (part, index) => part.type === "thought" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      AssistantDisclosure,
      {
        kind: "reasoning",
        title: "Reasoning",
        subtitle: isAssistantDisclosureStatusActive(status) && index === lastThoughtIndex ? "Streaming" : void 0,
        active: isAssistantDisclosureStatusActive(status) && index === lastThoughtIndex,
        highlighted: isLastMessage && index === lastThoughtIndex,
        contentClassName: "aaui-primitives-reasoning-text",
        children: part.text
      },
      `thought-${index}`
    ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      AssistantMarkdownText,
      {
        className: "aaui-primitives-markdown",
        children: part.text
      },
      `text-${index}`
    )
  ) });
}
function AssistantAnswerTextPart({ text }) {
  const role = (0, import_react8.useAuiState)((state) => state.message.role);
  if (role !== "assistant") {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-text", children: text });
  }
  const textParts = splitAssistantThoughtBlocks(text).filter((part) => part.type === "text" && part.text.trim().length > 0).map((part) => part.text.trim());
  if (textParts.length === 0) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_jsx_runtime5.Fragment, { children: textParts.map((part, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    AssistantMarkdownText,
    {
      className: "aaui-primitives-markdown",
      children: part
    },
    `answer-text-${index}`
  )) });
}
function AssistantWorkTextPart({ text }) {
  const thoughtParts = splitAssistantThoughtBlocks(text).filter((part) => part.type === "thought" && part.text.trim().length > 0).map((part) => part.text.trim());
  if (thoughtParts.length === 0) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_jsx_runtime5.Fragment, { children: thoughtParts.map((part, index) => /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "aaui-primitives-work-detail", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-work-detail__label", children: "Reasoning" }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-reasoning-text", children: part })
  ] }, `work-thought-${index}`)) });
}
function AssistantReasoningPart({ text }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-reasoning-text", children: text });
}
function AssistantSourcePart({ title, url }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("a", { className: "aaui-primitives-source", href: url, target: "_blank", rel: "noreferrer", children: title ?? url });
}
function AssistantImagePart({ image, filename }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("img", { className: "aaui-primitives-image", src: image, alt: filename ?? "" });
}
function AssistantFilePart({ filename, mimeType }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-file", children: filename ?? mimeType });
}
function AssistantDataPart(props) {
  const { renderers } = useAssistantAgent();
  const Renderer = renderers[props.name];
  if (Renderer) {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Renderer, { type: props.name, data: props.data });
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { className: "aaui-primitives-pre", children: stringifyData(props.data) });
}
function AssistantToolPart({
  toolName,
  args,
  result,
  isError,
  status
}) {
  const active = isAssistantDisclosureStatusActive(status);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    AssistantDisclosure,
    {
      kind: "tool",
      title: toolName,
      subtitle: isError ? "Error" : active ? "Running" : void 0,
      active,
      highlighted: Boolean(isError),
      defaultOpen: Boolean(isError),
      className: "aaui-primitives-tool",
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { children: stringifyData(result ?? args) })
    }
  );
}
function AssistantWorkToolPart({
  toolName,
  args,
  result,
  isError,
  status
}) {
  const active = isAssistantDisclosureStatusActive(status);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    "section",
    {
      className: "aaui-primitives-work-detail aaui-primitives-work-detail--tool",
      "data-active": active ? "true" : "false",
      "data-error": isError ? "true" : "false",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-work-detail__label", children: [
          toolName,
          isError ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: "Error" }) : active ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: "Running" }) : null
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { children: stringifyData(result ?? args) })
      ]
    }
  );
}
function AssistantWorkReasoningGroup({ children }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "aaui-primitives-work-detail-group", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-work-detail-group__label", children: "Reasoning" }),
    children
  ] });
}
function AssistantWorkToolGroup({
  children,
  startIndex,
  endIndex
}) {
  const count = Math.max(0, endIndex - startIndex + 1);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "aaui-primitives-work-detail-group", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-work-detail-group__label", children: count === 1 ? "Tool call" : `${count} tool calls` }),
    children
  ] });
}
function AssistantWorkStepPager({ active }) {
  const parts = (0, import_react8.useAuiState)((state) => state.message.parts);
  const steps = (0, import_react9.useMemo)(
    () => buildAssistantWorkSteps(parts),
    [parts]
  );
  const latestActiveIndex = findLastIndex(steps, (step) => step.active);
  const latestIndex = latestActiveIndex >= 0 ? latestActiveIndex : Math.max(0, steps.length - 1);
  const [selectedIndex, setSelectedIndex] = (0, import_react9.useState)(latestIndex);
  const [followLatest, setFollowLatest] = (0, import_react9.useState)(true);
  const selectedStep = steps[selectedIndex] ?? steps[latestIndex];
  const displayIndex = selectedStep ? steps.findIndex((step) => step.id === selectedStep.id) : -1;
  const currentIndex = displayIndex >= 0 ? displayIndex : latestIndex;
  const canGoPrevious = currentIndex > 0;
  const canGoNext = currentIndex >= 0 && currentIndex < steps.length - 1;
  (0, import_react9.useEffect)(() => {
    if (steps.length === 0) {
      setSelectedIndex(0);
      setFollowLatest(true);
      return;
    }
    setSelectedIndex((current) => {
      if (followLatest || current >= steps.length) {
        return latestIndex;
      }
      return current;
    });
  }, [followLatest, latestIndex, steps.length]);
  (0, import_react9.useEffect)(() => {
    if (active) {
      setFollowLatest(true);
    }
  }, [active]);
  if (!selectedStep) {
    return null;
  }
  const goToStep = (nextIndex) => {
    const boundedIndex = Math.min(Math.max(0, nextIndex), steps.length - 1);
    setSelectedIndex(boundedIndex);
    setFollowLatest(boundedIndex === steps.length - 1);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-work-stepper", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-work-stepper__header", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-work-stepper__title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: selectedStep.title }),
        selectedStep.statusLabel ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: selectedStep.statusLabel }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-work-stepper__controls", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { className: "aaui-primitives-work-stepper__count", children: [
          currentIndex + 1,
          " / ",
          steps.length
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            type: "button",
            className: "aaui-primitives-icon-button aaui-primitives-work-stepper__button",
            "aria-label": "Previous work step",
            title: "Previous work step",
            disabled: !canGoPrevious,
            onClick: () => goToStep(currentIndex - 1),
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "arrow-left" })
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "button",
          {
            type: "button",
            className: "aaui-primitives-icon-button aaui-primitives-work-stepper__button",
            "aria-label": "Next work step",
            title: "Next work step",
            disabled: !canGoNext,
            onClick: () => goToStep(currentIndex + 1),
            children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "arrow-right" })
          }
        )
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "section",
      {
        className: "aaui-primitives-work-detail aaui-primitives-work-detail--single",
        "data-active": selectedStep.active ? "true" : "false",
        "data-error": selectedStep.error ? "true" : "false",
        "data-kind": selectedStep.kind,
        children: selectedStep.kind === "tool" ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { children: selectedStep.content }) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-reasoning-text", children: selectedStep.content })
      }
    )
  ] });
}
function NullPart() {
  return null;
}
function NullGroup() {
  return null;
}
function AssistantReasoningGroup({
  children,
  startIndex,
  endIndex
}) {
  const { active, highlighted } = usePartGroupDisclosureState({
    startIndex,
    endIndex,
    type: "reasoning"
  });
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    AssistantDisclosure,
    {
      kind: "reasoning",
      title: "Reasoning",
      subtitle: active ? "Streaming" : void 0,
      active,
      highlighted,
      className: "aaui-primitives-reasoning-group",
      contentClassName: "aaui-primitives-reasoning-group__content",
      children
    }
  );
}
function AssistantToolGroup({
  children,
  startIndex,
  endIndex
}) {
  const { active, highlighted, count } = usePartGroupDisclosureState({
    startIndex,
    endIndex,
    type: "tool-call"
  });
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    AssistantDisclosure,
    {
      kind: "tool",
      title: count === 1 ? "Tool call" : `${count} tool calls`,
      subtitle: active ? "Running" : void 0,
      active,
      highlighted,
      className: "aaui-primitives-tool-group",
      contentClassName: "aaui-primitives-tool-group__content",
      children
    }
  );
}
function AssistantMessageParts({
  mode = "all"
}) {
  const components = (0, import_react9.useMemo)(() => {
    if (mode === "answer") {
      return {
        Text: AssistantAnswerTextPart,
        Reasoning: NullPart,
        Source: AssistantSourcePart,
        Image: AssistantImagePart,
        File: AssistantFilePart,
        data: {
          Fallback: AssistantDataPart
        },
        tools: {
          Fallback: NullPart
        },
        ToolGroup: NullGroup,
        ReasoningGroup: NullGroup,
        Empty: NullPart
      };
    }
    if (mode === "work") {
      return {
        Text: AssistantWorkTextPart,
        Reasoning: AssistantReasoningPart,
        Source: NullPart,
        Image: NullPart,
        File: NullPart,
        data: {
          Fallback: NullPart
        },
        tools: {
          Fallback: AssistantWorkToolPart
        },
        ToolGroup: AssistantWorkToolGroup,
        ReasoningGroup: AssistantWorkReasoningGroup,
        Empty: NullPart
      };
    }
    return {
      Text: AssistantTextPart,
      Reasoning: AssistantReasoningPart,
      Source: AssistantSourcePart,
      Image: AssistantImagePart,
      File: AssistantFilePart,
      data: {
        Fallback: AssistantDataPart
      },
      tools: {
        Fallback: AssistantToolPart
      },
      ToolGroup: AssistantToolGroup,
      ReasoningGroup: AssistantReasoningGroup
    };
  }, [mode]);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    import_react8.MessagePrimitive.Parts,
    {
      components,
      unstable_showEmptyOnNonTextEnd: mode !== "all" ? false : void 0
    }
  );
}
function AssistantWorkSummary() {
  const { tool_display_mode } = useAssistantAgent();
  const parts = (0, import_react8.useAuiState)((state) => state.message.parts);
  const messageStatus = (0, import_react8.useAuiState)((state) => state.message.status);
  const hasWork = parts.some(isAssistantWorkPart);
  const active = isAssistantDisclosureStatusActive(messageStatus) || parts.some(isAssistantWorkPartActive);
  const durationMs = useAssistantWorkDuration({
    active,
    hasWork: hasWork && tool_display_mode !== "hidden"
  });
  const label = getAssistantWorkLabel({ active, durationMs });
  if (!hasWork) {
    return null;
  }
  if (tool_display_mode === "hidden") {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
      "div",
      {
        className: "aaui-primitives-hidden-progress",
        "data-active": active ? "true" : "false",
        role: "status",
        "aria-live": "polite",
        children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "span",
            {
              className: "aaui-primitives-hidden-progress__dot",
              "aria-hidden": "true"
            }
          ),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: getAssistantHiddenProgressLabel(parts, active) })
        ]
      }
    );
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    AssistantDisclosure,
    {
      kind: "reasoning",
      title: label,
      active,
      showIcon: false,
      className: "aaui-primitives-work-summary",
      contentClassName: "aaui-primitives-work-summary__content",
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantWorkStepPager, { active })
    }
  );
}
function UserActionBar() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    import_react8.ActionBarPrimitive.Root,
    {
      className: "aaui-primitives-action-bar aaui-primitives-action-bar--user",
      autohide: "not-last",
      autohideFloat: "single-branch",
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        import_react8.ActionBarPrimitive.Copy,
        {
          className: "aaui-primitives-icon-button",
          title: "Copy message",
          "aria-label": "Copy message",
          children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "copy" })
        }
      )
    }
  );
}
function AssistantActionBar() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    import_react8.ActionBarPrimitive.Root,
    {
      className: "aaui-primitives-action-bar",
      autohide: "not-last",
      autohideFloat: "single-branch",
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        import_react8.ActionBarPrimitive.Copy,
        {
          className: "aaui-primitives-icon-button",
          copiedDuration: 1400,
          title: "Copy message",
          "aria-label": "Copy message",
          children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "copy" })
        }
      )
    }
  );
}
function QuoteBlock({ text }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("blockquote", { className: "aaui-primitives-quote", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-quote__icon", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "quote" }) }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-quote__text", children: text })
  ] });
}
function AssistantMessage() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_react8.MessagePrimitive.Root, { className: "aaui-primitives-message aaui-primitives-message--assistant", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-message__avatar", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "spark" }) }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-message__body", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-message__content", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantWorkSummary, {}),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantMessageParts, { mode: "answer" })
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-message__footer", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantActionBar, {}) })
    ] })
  ] });
}
function UserMessage() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.MessagePrimitive.Root, { className: "aaui-primitives-message aaui-primitives-message--user", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-message__body", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-message__content", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.MessagePrimitive.Quote, { children: (quote) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(QuoteBlock, { ...quote }) }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantMessageParts, {})
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-message__footer", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(UserActionBar, {}) })
  ] }) });
}
function ThreadMessage() {
  const role = (0, import_react8.useAuiState)((state) => state.message.role);
  if (role === "user") {
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(UserMessage, {});
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantMessage, {});
}
function GlobalUiMessages() {
  const uiMessages = (0, import_react_langgraph2.useLangGraphUIMessages)();
  const { renderers } = useAssistantAgent();
  const globalMessages = uiMessages.filter(
    (message) => !message.metadata?.message_id
  );
  if (globalMessages.length === 0) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-global-ui", children: globalMessages.map((message) => {
    const Renderer = renderers[message.name];
    return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("section", { className: "aaui-primitives-global-ui__item", children: Renderer ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      Renderer,
      {
        type: message.name,
        data: message.props,
        metadata: message.metadata,
        message_id: message.metadata?.message_id
      }
    ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { children: stringifyData(message.props) }) }, message.id);
  }) });
}
function InterruptActions() {
  const interrupt = (0, import_react_langgraph2.useLangGraphInterruptState)();
  const send = (0, import_react_langgraph2.useLangGraphSend)();
  const { interrupt_actions } = useAssistantAgent();
  if (!interrupt) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-interrupt", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { children: "Action required" }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { children: stringifyData(interrupt.value) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-interrupt__actions", children: interrupt_actions.map((action) => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "button",
      {
        type: "button",
        className: "aaui-primitives-button aaui-primitives-button--secondary",
        onClick: () => void send([], {
          command: { resume: action.resume_value }
        }),
        children: action.label
      },
      action.id
    )) })
  ] });
}
function ContextPreview() {
  const { resolve_current_page_context } = useAssistantAgent();
  const [preview, setPreview] = (0, import_react9.useState)("{}");
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("details", { className: "aaui-primitives-context-preview", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      "summary",
      {
        onClick: () => {
          void resolve_current_page_context().then((context) => {
            setPreview(stringifyData(context));
          });
        },
        children: "Page context"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("pre", { children: preview })
  ] });
}
function ComposerQuotePreview() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_react8.ComposerPrimitive.Quote, { className: "aaui-primitives-composer-quote", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-composer-quote__icon", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "quote" }) }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.ComposerPrimitive.QuoteText, { className: "aaui-primitives-composer-quote__text" }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
      import_react8.ComposerPrimitive.QuoteDismiss,
      {
        className: "aaui-primitives-composer-quote__dismiss",
        title: "Dismiss quote",
        "aria-label": "Dismiss quote",
        children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "x" })
      }
    )
  ] });
}
function SelectionToolbar() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.SelectionToolbarPrimitive.Root, { className: "aaui-primitives-selection-toolbar", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    import_react8.SelectionToolbarPrimitive.Quote,
    {
      className: "aaui-primitives-selection-toolbar__button",
      title: "Quote selected text",
      "aria-label": "Quote selected text",
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "quote" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: "Quote" })
      ]
    }
  ) });
}
function AssistantComposer() {
  const aui = (0, import_react8.useAui)();
  const send = (0, import_react_langgraph2.useLangGraphSend)();
  const quote = (0, import_react8.useAuiState)((state) => state.composer.quote);
  const text = (0, import_react8.useAuiState)((state) => state.composer.text);
  const runConfig = (0, import_react8.useAuiState)((state) => state.composer.runConfig);
  const isRunning = (0, import_react8.useAuiState)((state) => state.thread.isRunning);
  const handleSubmit = (event) => {
    if (!quote) {
      return;
    }
    event.preventDefault();
    if (isRunning || !text.trim()) {
      return;
    }
    const message = {
      type: "human",
      content: text,
      additional_kwargs: {
        metadata: {
          quote
        }
      }
    };
    void send([message], { runConfig });
    aui.thread().composer().setText("");
    aui.thread().composer().setQuote(void 0);
  };
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    import_react8.ComposerPrimitive.Root,
    {
      className: "aaui-primitives-composer",
      onSubmit: handleSubmit,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ComposerQuotePreview, {}),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          import_react8.ComposerPrimitive.Input,
          {
            className: "aaui-primitives-composer__input",
            placeholder: "Ask anything about this workspace...",
            rows: 1,
            autoFocus: true
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-composer__actions", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.AuiIf, { condition: (state) => state.thread.isRunning, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            import_react8.ComposerPrimitive.Cancel,
            {
              className: "aaui-primitives-composer__button aaui-primitives-composer__button--stop",
              title: "Stop generating",
              "aria-label": "Stop generating",
              children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "square" })
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.AuiIf, { condition: (state) => !state.thread.isRunning, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            import_react8.ComposerPrimitive.Send,
            {
              className: "aaui-primitives-composer__button aaui-primitives-composer__button--send",
              title: "Send message",
              "aria-label": "Send message",
              children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "send" })
            }
          ) })
        ] })
      ]
    }
  );
}
function ThreadWelcome({ title }) {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-welcome", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-welcome__mark", "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "spark" }) }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("h1", { children: title }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("p", { children: "Ask a question about the current page, selected records, or business data." })
  ] });
}
function ThreadScrollToBottom() {
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
    import_react8.ThreadPrimitive.ScrollToBottom,
    {
      className: "aaui-primitives-scroll-button",
      title: "Scroll to bottom",
      "aria-label": "Scroll to bottom",
      children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "arrow-down" })
    }
  );
}
function shortThreadId(threadId) {
  if (!threadId) {
    return "";
  }
  return threadId.length > 8 ? threadId.slice(0, 8) : threadId;
}
function AssistantThreadListItem({
  show_thread_ids
}) {
  const threadId = (0, import_react8.useAuiState)(
    (state) => state.threadListItem.externalId ?? state.threadListItem.remoteId
  );
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.ThreadListItemPrimitive.Root, { className: "aaui-primitives-thread-item", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_react8.ThreadListItemPrimitive.Trigger, { className: "aaui-primitives-thread-item__trigger", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-thread-item__title", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.ThreadListItemPrimitive.Title, { fallback: "New thread" }) }),
    show_thread_ids && threadId ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-thread-item__meta", children: shortThreadId(threadId) }) : null
  ] }) });
}
function AssistantThreadHistory({
  collapsed,
  onCollapsedChange,
  show_thread_ids
}) {
  const aui = (0, import_react8.useAui)();
  const isLoading = (0, import_react8.useAuiState)((state) => state.threads.isLoading);
  const isRunning = (0, import_react8.useAuiState)((state) => state.thread.isRunning);
  const threadCount = (0, import_react8.useAuiState)((state) => state.threads.threadIds.length);
  const wasRunningRef = (0, import_react9.useRef)(false);
  (0, import_react9.useEffect)(() => {
    void aui.threads().reload();
  }, [aui]);
  (0, import_react9.useEffect)(() => {
    if (wasRunningRef.current && !isRunning) {
      void aui.threads().reload();
    }
    wasRunningRef.current = isRunning;
  }, [aui, isRunning]);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
    "aside",
    {
      className: collapsed ? "aaui-primitives-history aaui-primitives-history--collapsed" : "aaui-primitives-history",
      "aria-label": collapsed ? "Assistant threads, collapsed" : "Assistant threads",
      "data-collapsed": collapsed,
      children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-history__header", children: [
          collapsed ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            "span",
            {
              className: "aaui-primitives-history__collapsed-label",
              "aria-hidden": "true",
              children: "Threads"
            }
          ) : /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { children: "Threads" }),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { children: isLoading ? "Loading" : `${threadCount} recent` })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-history__actions", children: [
            !collapsed ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                type: "button",
                className: "aaui-primitives-icon-button",
                title: "Refresh threads",
                "aria-label": "Refresh threads",
                onClick: () => void aui.threads().reload(),
                children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: "refresh" })
              }
            ) : null,
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              "button",
              {
                type: "button",
                className: "aaui-primitives-icon-button",
                title: collapsed ? "Show threads" : "Hide threads",
                "aria-label": collapsed ? "Show threads" : "Hide threads",
                "aria-expanded": !collapsed,
                onClick: () => onCollapsedChange(!collapsed),
                children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(Icon, { name: collapsed ? "arrow-right" : "arrow-left" })
              }
            )
          ] })
        ] }),
        !collapsed ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_react8.ThreadListPrimitive.Root, { className: "aaui-primitives-thread-list", children: [
          /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.ThreadListPrimitive.Items, { children: () => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantThreadListItem, { show_thread_ids }) }),
          !isLoading && threadCount === 0 ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-thread-list__empty", children: "No previous threads" }) : null
        ] }) : null
      ]
    }
  );
}
function AssistantAgentThread({
  title = "Assistant",
  show_thread_actions = true,
  show_thread_ids = true,
  show_context_preview = false
}) {
  const [isHistoryCollapsed, setIsHistoryCollapsed] = (0, import_react9.useState)(false);
  const isRunning = (0, import_react8.useAuiState)((state) => state.thread.isRunning);
  const isLoading = (0, import_react8.useAuiState)((state) => state.thread.isLoading);
  const threadId = (0, import_react8.useAuiState)(
    (state) => state.threadListItem.externalId ?? state.threadListItem.remoteId
  );
  const statusLabel = (0, import_react9.useMemo)(() => {
    if (isLoading) {
      return "Loading";
    }
    return isRunning ? "Streaming" : "Ready";
  }, [isLoading, isRunning]);
  return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("section", { className: "aaui-primitives-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-topbar", children: [
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-topbar__title", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-topbar__eyebrow", children: "AI assistant" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("strong", { children: title }),
        show_thread_ids && threadId ? /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("span", { children: [
          "Thread ",
          threadId
        ] }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-topbar__actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("span", { className: "aaui-primitives-status", "data-running": isRunning, children: statusLabel }),
        show_thread_actions ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          import_react8.ThreadListPrimitive.New,
          {
            className: "aaui-primitives-button aaui-primitives-button--secondary",
            children: "New thread"
          }
        ) : null
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(
      "div",
      {
        className: show_thread_actions && isHistoryCollapsed ? "aaui-primitives-main aaui-primitives-main--history-collapsed" : show_thread_actions ? "aaui-primitives-main" : "aaui-primitives-main aaui-primitives-main--no-history",
        children: [
          show_thread_actions ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
            AssistantThreadHistory,
            {
              collapsed: isHistoryCollapsed,
              onCollapsedChange: setIsHistoryCollapsed,
              show_thread_ids
            }
          ) : null,
          /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_react8.ThreadPrimitive.Root, { className: "aaui-primitives-thread", children: [
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
              import_react8.ThreadPrimitive.Viewport,
              {
                className: "aaui-primitives-viewport",
                turnAnchor: "top",
                autoScroll: true,
                scrollToBottomOnRunStart: true,
                scrollToBottomOnInitialize: true,
                scrollToBottomOnThreadSwitch: true,
                children: /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("div", { className: "aaui-primitives-thread-shell", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.AuiIf, { condition: (state) => state.thread.isEmpty, children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ThreadWelcome, { title }) }),
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("div", { className: "aaui-primitives-message-list", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(import_react8.ThreadPrimitive.Messages, { children: () => /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ThreadMessage, {}) }) }),
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(GlobalUiMessages, {}),
                  /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)(import_react8.ThreadPrimitive.ViewportFooter, { className: "aaui-primitives-viewport-footer", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ThreadScrollToBottom, {}),
                    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(AssistantComposer, {})
                  ] })
                ] })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(SelectionToolbar, {})
          ] })
        ]
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(InterruptActions, {}),
    show_context_preview ? /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(ContextPreview, {}) : null
  ] });
}

// src/assistant-agent-widget.tsx
var import_react10 = require("@assistant-ui/react");
var import_react_langgraph3 = require("@assistant-ui/react-langgraph");
var import_react11 = require("react");
var import_jsx_runtime6 = require("react/jsx-runtime");
function stringifyData2(value) {
  if (typeof value === "string") {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
function findLastIndex2(items, predicate) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    if (predicate(items[index], index)) {
      return index;
    }
  }
  return -1;
}
function partContainsThoughtBlock(part) {
  return part.type === "text" && splitAssistantThoughtBlocks(part.text).some((item) => item.type === "thought");
}
function getLastOperationalPartIndex(message) {
  if (message.role !== "assistant") {
    return -1;
  }
  return findLastIndex2(
    message.content,
    (part) => part.type === "reasoning" || part.type === "tool-call" || partContainsThoughtBlock(part)
  );
}
function MessagePartView({
  part,
  isAssistantMessage: isAssistantMessage2,
  isLatestOperationalPart,
  isLatestMessage,
  messageActive
}) {
  const { renderers, tool_display_mode } = useAssistantAgent();
  if (part.type === "reasoning") {
    if (tool_display_mode === "hidden") {
      return null;
    }
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      AssistantDisclosure,
      {
        kind: "reasoning",
        title: "Reasoning",
        subtitle: messageActive && isLatestOperationalPart ? "Streaming" : void 0,
        active: messageActive && isLatestOperationalPart,
        highlighted: isLatestMessage && isLatestOperationalPart,
        contentClassName: "aaui-reasoning__text",
        children: part.text
      }
    );
  }
  if (part.type === "text") {
    if (!isAssistantMessage2) {
      return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("p", { className: "aaui-message__text", children: part.text });
    }
    const parts = splitAssistantThoughtBlocks(part.text);
    const lastThoughtIndex = findLastIndex2(
      parts,
      (item) => item.type === "thought"
    );
    if (tool_display_mode === "hidden") {
      return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_jsx_runtime6.Fragment, { children: parts.map(
        (item, index) => item.type === "text" && item.text.trim() ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
          AssistantMarkdownText,
          {
            className: "aaui-message__markdown",
            children: item.text
          },
          `text-${index}`
        ) : null
      ) });
    }
    if (parts.length === 1 && parts[0]?.type === "text") {
      return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(AssistantMarkdownText, { className: "aaui-message__markdown", children: parts[0].text });
    }
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_jsx_runtime6.Fragment, { children: parts.map(
      (item, index) => item.type === "thought" ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        AssistantDisclosure,
        {
          kind: "reasoning",
          title: "Reasoning",
          subtitle: messageActive && isLatestOperationalPart && index === lastThoughtIndex ? "Streaming" : void 0,
          active: messageActive && isLatestOperationalPart && index === lastThoughtIndex,
          highlighted: isLatestMessage && isLatestOperationalPart && index === lastThoughtIndex,
          contentClassName: "aaui-reasoning__text",
          children: item.text
        },
        `thought-${index}`
      ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        AssistantMarkdownText,
        {
          className: "aaui-message__markdown",
          children: item.text
        },
        `text-${index}`
      )
    ) });
  }
  if (part.type === "data") {
    const Renderer = renderers[part.name];
    if (Renderer) {
      return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Renderer, { type: part.name, data: part.data });
    }
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("pre", { className: "aaui-message__data", children: stringifyData2(part.data) });
  }
  if (part.type === "tool-call") {
    if (tool_display_mode === "hidden") {
      return null;
    }
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      AssistantDisclosure,
      {
        kind: "tool",
        title: part.toolName,
        subtitle: part.isError ? "Error" : messageActive && isLatestOperationalPart ? "Running" : void 0,
        active: messageActive && isLatestOperationalPart,
        highlighted: isLatestMessage && isLatestOperationalPart || Boolean(part.isError),
        defaultOpen: Boolean(part.isError),
        className: "aaui-tool-call",
        children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("pre", { children: stringifyData2(part.result ?? part.args) })
      }
    );
  }
  if (part.type === "source") {
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("a", { className: "aaui-source", href: part.url, target: "_blank", rel: "noreferrer", children: part.title ?? part.url });
  }
  if (part.type === "image") {
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("img", { className: "aaui-image", src: part.image, alt: part.filename ?? "" });
  }
  if (part.type === "file") {
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "aaui-file", children: part.filename ?? part.mimeType });
  }
  return null;
}
function MessageView({
  message,
  isLatestMessage
}) {
  const lastOperationalPartIndex = getLastOperationalPartIndex(message);
  const messageActive = isAssistantDisclosureStatusActive(message.status);
  const { tool_display_mode } = useAssistantAgent();
  const showHiddenProgress = message.role === "assistant" && tool_display_mode === "hidden" && lastOperationalPartIndex >= 0;
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("article", { className: `aaui-message aaui-message--${message.role}`, children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "aaui-message__role", children: message.role === "assistant" ? "Assistant" : "You" }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "aaui-message__content", children: [
      showHiddenProgress ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
        "div",
        {
          className: "aaui-primitives-hidden-progress",
          "data-active": messageActive ? "true" : "false",
          role: "status",
          "aria-live": "polite",
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "span",
              {
                className: "aaui-primitives-hidden-progress__dot",
                "aria-hidden": "true"
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { children: getAssistantHiddenProgressLabel(
              message.content,
              messageActive
            ) })
          ]
        }
      ) : null,
      message.content.map((part, index) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        MessagePartView,
        {
          part,
          isAssistantMessage: message.role === "assistant",
          isLatestOperationalPart: index === lastOperationalPartIndex,
          isLatestMessage,
          messageActive
        },
        `${part.type}-${index}`
      ))
    ] })
  ] });
}
function GlobalUiMessages2() {
  const uiMessages = (0, import_react_langgraph3.useLangGraphUIMessages)();
  const { renderers } = useAssistantAgent();
  const globalMessages = uiMessages.filter(
    (message) => !message.metadata?.message_id
  );
  if (globalMessages.length === 0) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "aaui-global-ui", children: globalMessages.map((message) => {
    const Renderer = renderers[message.name];
    return /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("section", { className: "aaui-global-ui__item", children: Renderer ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      Renderer,
      {
        type: message.name,
        data: message.props,
        metadata: message.metadata,
        message_id: message.metadata?.message_id
      }
    ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("pre", { children: stringifyData2(message.props) }) }, message.id);
  }) });
}
function Composer() {
  const send = (0, import_react_langgraph3.useLangGraphSend)();
  const isRunning = (0, import_react10.useAuiState)((state) => state.thread.isRunning);
  const [content, setContent] = (0, import_react11.useState)("");
  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed || isRunning) {
      return;
    }
    setContent("");
    void send([{ type: "human", content: trimmed }], {});
  };
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("form", { className: "aaui-composer", onSubmit: handleSubmit, children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      "textarea",
      {
        value: content,
        onChange: (event) => setContent(event.target.value),
        onKeyDown: (event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }
        },
        placeholder: "Ask the agent...",
        rows: 1
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("button", { type: "submit", disabled: !content.trim() || isRunning, children: "Send" })
  ] });
}
function InterruptActions2() {
  const interrupt = (0, import_react_langgraph3.useLangGraphInterruptState)();
  const send = (0, import_react_langgraph3.useLangGraphSend)();
  const { interrupt_actions } = useAssistantAgent();
  if (!interrupt) {
    return null;
  }
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "aaui-interrupt", children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("strong", { children: "Action required" }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("pre", { children: stringifyData2(interrupt.value) })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "aaui-interrupt__actions", children: interrupt_actions.map((action) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      "button",
      {
        type: "button",
        onClick: () => void send([], {
          command: { resume: action.resume_value }
        }),
        children: action.label
      },
      action.id
    )) })
  ] });
}
function ContextPreview2() {
  const { resolve_current_page_context } = useAssistantAgent();
  const [preview, setPreview] = (0, import_react11.useState)("{}");
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("details", { className: "aaui-context-preview", children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
      "summary",
      {
        onClick: () => {
          void resolve_current_page_context().then((context) => {
            setPreview(stringifyData2(context));
          });
        },
        children: "Page context"
      }
    ),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("pre", { children: preview })
  ] });
}
function AssistantAgentWidget({
  title = "Assistant",
  show_thread_actions = true,
  show_thread_ids = true,
  show_context_preview = false
}) {
  const aui = (0, import_react10.useAui)();
  const messages = (0, import_react10.useAuiState)((state) => state.thread.messages);
  const isRunning = (0, import_react10.useAuiState)((state) => state.thread.isRunning);
  const isLoading = (0, import_react10.useAuiState)((state) => state.thread.isLoading);
  const threadId = (0, import_react10.useAuiState)(
    (state) => state.threadListItem.externalId ?? state.threadListItem.remoteId
  );
  const statusLabel = (0, import_react11.useMemo)(() => {
    if (isLoading) {
      return "Loading";
    }
    return isRunning ? "Streaming" : "Ready";
  }, [isLoading, isRunning]);
  return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("section", { className: "aaui-root", children: [
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("header", { className: "aaui-header", children: [
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "aaui-eyebrow", children: "assistant-ui runtime" }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("h2", { children: title }),
        show_thread_ids && threadId ? /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("p", { children: [
          "Thread ",
          threadId
        ] }) : null
      ] }),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "aaui-header__actions", children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "aaui-status", children: statusLabel }),
        show_thread_actions ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
          "button",
          {
            type: "button",
            onClick: () => void aui.threads().switchToNewThread(),
            children: "New thread"
          }
        ) : null
      ] })
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "aaui-thread", children: [
      messages.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "aaui-empty", children: "Start a conversation with the agent." }) : messages.map((message, index) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
        MessageView,
        {
          message,
          isLatestMessage: index === messages.length - 1
        },
        message.id
      )),
      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(GlobalUiMessages2, {})
    ] }),
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(InterruptActions2, {}),
    show_context_preview ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(ContextPreview2, {}) : null,
    /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Composer, {})
  ] });
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  AssistantAgentChartRenderer,
  AssistantAgentProvider,
  AssistantAgentThread,
  AssistantAgentWidget,
  useAssistantAgent,
  useAssistantAgentPageContext
});
