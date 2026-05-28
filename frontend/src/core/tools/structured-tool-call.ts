import {
  hasExecutionTrace,
  omitExecutionTrace,
} from "@/core/tools/execution-trace";

export type JsonRecord = Record<string, unknown>;

export interface StructuredToolCallDisplay {
  title: string;
  summary: string;
  inputSummary: string;
  resultSummary: string;
  detail: string | null;
  failed: boolean;
  hasResult: boolean;
  hasTrace: boolean;
  parsedResult: unknown;
  payloadResult: unknown;
}

interface StructuredToolCallInput {
  name: string;
  args: JsonRecord;
  result?: unknown;
  fallbackLabel?: string;
}

const DISPLAY_HINT_KEYS = ["display_hint", "displayHint"] as const;
const METADATA_KEYS = ["metadata", "meta"] as const;
const NESTED_PAYLOAD_KEYS = ["result", "data", "output"] as const;

export function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export function unwrapToolResult(result: unknown): unknown {
  if (typeof result === "string") {
    return parseJsonText(result);
  }

  if (Array.isArray(result)) {
    const textParts = result
      .map((item) =>
        isJsonRecord(item) && typeof item.text === "string" ? item.text : null,
      )
      .filter((item): item is string => Boolean(item));

    if (textParts.length === 1) {
      return parseJsonText(textParts[0]!);
    }
    if (textParts.length > 1) {
      return parseJsonText(textParts.join("\n"));
    }
  }

  return result;
}

function readString(record: JsonRecord | undefined, keys: string[]) {
  if (!record) {
    return undefined;
  }
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function readRecordFromKeys(
  value: unknown,
  keys: readonly string[],
): JsonRecord | undefined {
  if (!isJsonRecord(value)) {
    return undefined;
  }

  for (const key of keys) {
    const candidate = value[key];
    if (isJsonRecord(candidate)) {
      return candidate;
    }
  }

  for (const key of NESTED_PAYLOAD_KEYS) {
    const nested = value[key];
    const candidate = readRecordFromKeys(nested, keys);
    if (candidate) {
      return candidate;
    }
  }

  return undefined;
}

function displayHintTitle(value: unknown) {
  const hint = readRecordFromKeys(value, DISPLAY_HINT_KEYS);
  return readString(hint, ["title", "heading", "summary"]);
}

function displayHintLabel(value: unknown) {
  const hint = readRecordFromKeys(value, DISPLAY_HINT_KEYS);
  return readString(hint, [
    "tool_label",
    "toolLabel",
    "display_name",
    "displayName",
    "label",
    "name",
  ]);
}

function metadataLabel(value: unknown) {
  const metadata = readRecordFromKeys(value, METADATA_KEYS);
  return readString(metadata, [
    "tool_label",
    "toolLabel",
    "display_name",
    "displayName",
    "label",
    "name",
  ]);
}

function hasMetadata(value: unknown) {
  return Boolean(
    readRecordFromKeys(value, DISPLAY_HINT_KEYS) ??
    readRecordFromKeys(value, METADATA_KEYS),
  );
}

function hasMcpMarker(record: JsonRecord | undefined) {
  if (!record) {
    return false;
  }

  if (
    record.mcp === true ||
    typeof record.mcp_server === "string" ||
    typeof record.mcpServer === "string"
  ) {
    return true;
  }

  const marker = readString(record, [
    "source",
    "provider",
    "integration",
    "kind",
    "type",
  ]);
  return marker?.toLowerCase() === "mcp";
}

function inferToolSource(name: string, result: unknown) {
  const hint = readRecordFromKeys(result, DISPLAY_HINT_KEYS);
  const metadata = readRecordFromKeys(result, METADATA_KEYS);
  const nameTokens = name.toLowerCase().split(/[_\-\s.]+/);

  if (
    hasMcpMarker(hint) ||
    hasMcpMarker(metadata) ||
    nameTokens.includes("mcp")
  ) {
    return "MCP";
  }

  return null;
}

export function humanizeToolName(name: string) {
  const spaced = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!spaced) {
    return name;
  }

  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function buildTitle({
  name,
  result,
  fallbackLabel,
  hasTrace,
}: {
  name: string;
  result: unknown;
  fallbackLabel?: string;
  hasTrace: boolean;
}) {
  const source = inferToolSource(name, result);
  const label =
    displayHintLabel(result) ??
    metadataLabel(result) ??
    (hasMetadata(result) || source || hasTrace
      ? humanizeToolName(name)
      : (fallbackLabel ?? humanizeToolName(name)));
  const hintTitle = displayHintTitle(result);
  const blocked = isFailedToolResult(result);
  const parts = [source, label];

  if (hintTitle && hintTitle !== label) {
    parts.push(hintTitle);
  }
  if (blocked) {
    parts.push("blocked");
  }

  return parts.filter(Boolean).join(" · ");
}

export function summarizeToolValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "no result";
  }
  if (typeof value === "string") {
    return value.trim() ? `${value.length} chars` : "empty text";
  }
  if (Array.isArray(value)) {
    return `${value.length} items`;
  }
  if (isJsonRecord(value)) {
    if (Array.isArray(value.results)) {
      return `${value.results.length} result${value.results.length === 1 ? "" : "s"}`;
    }
    if (Array.isArray(value.items)) {
      return `${value.items.length} item${value.items.length === 1 ? "" : "s"}`;
    }
    if (Array.isArray(value.skills)) {
      return `${value.skills.length} skill${value.skills.length === 1 ? "" : "s"}`;
    }
    if (Array.isArray(value.capabilities)) {
      return `${value.capabilities.length} capabilit${value.capabilities.length === 1 ? "y" : "ies"}`;
    }

    const keys = Object.keys(value);
    const rawStatus = value.status;
    const status =
      typeof rawStatus === "string" ||
      typeof rawStatus === "number" ||
      typeof rawStatus === "boolean"
        ? String(rawStatus)
        : value.ok === false
          ? "failed"
          : value.ok === true
            ? "ok"
            : value.success === false
              ? "failed"
              : value.success === true
                ? "ok"
                : null;
    const structuredSummary = summarizeStructuredResult(value, status);
    if (structuredSummary) {
      return structuredSummary;
    }

    return [status, `${keys.length} fields`].filter(Boolean).join(" · ");
  }
  return typeof value;
}

function summarizeArgs(args: JsonRecord) {
  const argCount = Object.keys(args).length;
  return argCount === 0
    ? "no input parameters"
    : `${argCount} arg${argCount === 1 ? "" : "s"}`;
}

function formatDetailValue(key: string, value: unknown) {
  if (typeof value === "string" && value.trim()) {
    return truncateDetail(value.trim());
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value) && value.length > 0) {
    return `${value.length} ${key}`;
  }
  return null;
}

function truncateDetail(value: string) {
  const limit = 140;
  return value.length > limit ? `${value.slice(0, limit - 1)}...` : value;
}

function coerceDetailList(value: unknown) {
  if (Array.isArray(value)) {
    return value
      .map((item) =>
        typeof item === "string" ||
        typeof item === "number" ||
        typeof item === "boolean"
          ? String(item).trim()
          : "",
      )
      .filter(Boolean);
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return [];
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return coerceDetailList(parsed);
      }
    } catch {
      // Keep plain text values below.
    }
    return trimmed
      .split(/[,，、/\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

function formatListDetail(label: string, value: unknown) {
  const items = coerceDetailList(value);
  if (items.length === 0) {
    return null;
  }
  const visible = items.slice(0, 3).join(", ");
  const suffix = items.length > 3 ? ` +${items.length - 3}` : "";
  return `${label}: ${visible}${suffix}`;
}

function firstStringArg(args: JsonRecord, keys: string[]) {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) {
      return truncateDetail(value.trim());
    }
  }
  return null;
}

function scopedArgumentSummary(args: JsonRecord) {
  const parts = [
    firstStringArg(args, [
      "time_range",
      "timeRange",
      "time_window",
      "timeWindow",
    ]),
    formatListDetail("regions", args.regions),
    formatListDetail("indicators", args.indicators),
    formatListDetail(
      "compare",
      args.comparison_regions ?? args.comparisonRegions,
    ),
  ].filter((value): value is string => Boolean(value));

  return parts.length > 0 ? parts.join(" · ") : null;
}

function primaryArgument(args: JsonRecord) {
  const scopedSummary = scopedArgumentSummary(args);
  if (scopedSummary) {
    return scopedSummary;
  }

  const preferredKeys = [
    "description",
    "query",
    "prompt",
    "path",
    "url",
    "command",
    "title",
    "name",
  ];

  for (const key of preferredKeys) {
    const detail = formatDetailValue(key, args[key]);
    if (detail) {
      return detail;
    }
  }

  for (const [key, value] of Object.entries(args)) {
    const detail = formatDetailValue(key, value);
    if (detail) {
      return detail;
    }
  }

  return null;
}

function summarizeStructuredResult(value: JsonRecord, status: string | null) {
  const parts: string[] = [];
  const compliance =
    typeof value.compliant === "boolean"
      ? value.compliant
        ? "compliant"
        : "blocked"
      : null;

  if (compliance) {
    parts.push(compliance);
  } else if (status) {
    parts.push(status);
  }

  if (Array.isArray(value.capability_checks)) {
    parts.push(countLabel(value.capability_checks.length, "MCP check"));
  }
  if (Array.isArray(value.metric_rows)) {
    parts.push(countLabel(value.metric_rows.length, "metric"));
  }
  if (Array.isArray(value.visitor_mix_rows)) {
    parts.push(countLabel(value.visitor_mix_rows.length, "visitor segment"));
  }
  if (Array.isArray(value.od_flow_rows)) {
    parts.push(countLabel(value.od_flow_rows.length, "OD row"));
  }
  if (Array.isArray(value.regions) && parts.length > 1) {
    parts.push(countLabel(value.regions.length, "region"));
  }

  return parts.length > 1 ? parts.join(" · ") : null;
}

function countLabel(count: number, singular: string) {
  return `${count} ${singular}${count === 1 ? "" : "s"}`;
}

export function isFailedToolResult(value: unknown) {
  if (!isJsonRecord(value)) {
    return false;
  }
  if (value.ok === false || value.success === false) {
    return true;
  }

  const status =
    readString(value, ["status", "state"]) ??
    readString(readRecordFromKeys(value, METADATA_KEYS), ["status", "state"]);
  return status
    ? ["failed", "failure", "error", "blocked"].includes(status.toLowerCase())
    : false;
}

export function formatToolPayload(value: unknown): string {
  if (isJsonRecord(value) && Object.keys(value).length === 0) {
    return "(no input parameters)";
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2) ?? String(value);
}

export function buildStructuredToolCallDisplay({
  name,
  args,
  result,
  fallbackLabel,
}: StructuredToolCallInput): StructuredToolCallDisplay {
  const parsedResult = unwrapToolResult(result);
  const hasResult = parsedResult !== undefined && parsedResult !== null;
  const payloadResult = omitExecutionTrace(parsedResult);
  const hasTrace = hasExecutionTrace(parsedResult);
  const inputSummary = summarizeArgs(args);
  const resultSummary = hasResult
    ? summarizeToolValue(payloadResult)
    : "running";

  return {
    title: buildTitle({
      name,
      result: parsedResult,
      fallbackLabel,
      hasTrace,
    }),
    summary: [inputSummary, resultSummary, primaryArgument(args)]
      .filter(Boolean)
      .join(" · "),
    inputSummary,
    resultSummary,
    detail: primaryArgument(args),
    failed: isFailedToolResult(parsedResult),
    hasResult,
    hasTrace,
    parsedResult,
    payloadResult,
  };
}
