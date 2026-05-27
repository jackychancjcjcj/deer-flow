export type ExecutionTraceStatus = "complete" | "active" | "pending" | "failed";

export interface ExecutionTraceStep {
  id: string;
  title: string;
  detail?: string;
  kind?: string;
  status: ExecutionTraceStatus;
  input?: unknown;
  output?: unknown;
  metadata?: unknown;
  children: ExecutionTraceStep[];
}

const TRACE_KEYS = [
  "execution_trace",
  "trace_events",
  "tool_trace",
  "diagnostics_trace",
] as const;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: JsonRecord, keys: string[]) {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}

function readTraceSource(value: unknown): unknown {
  if (!isRecord(value)) {
    return undefined;
  }

  for (const key of TRACE_KEYS) {
    const source = value[key];
    if (Array.isArray(source)) {
      return source;
    }
  }

  const trace = value.trace;
  if (Array.isArray(trace)) {
    return trace;
  }
  if (isRecord(trace) && Array.isArray(trace.steps)) {
    return trace.steps;
  }

  const diagnostics = value.diagnostics;
  if (isRecord(diagnostics) && Array.isArray(diagnostics.execution_trace)) {
    return diagnostics.execution_trace;
  }

  return undefined;
}

function normalizeStatus(value: unknown): ExecutionTraceStatus {
  if (typeof value !== "string") {
    return "complete";
  }
  const normalized = value.toLowerCase();
  if (["failed", "failure", "error", "blocked"].includes(normalized)) {
    return "failed";
  }
  if (["active", "running", "in_progress", "started"].includes(normalized)) {
    return "active";
  }
  if (["pending", "queued", "waiting"].includes(normalized)) {
    return "pending";
  }
  return "complete";
}

function normalizeTraceItem(
  item: unknown,
  index: number,
): ExecutionTraceStep | null {
  if (typeof item === "string") {
    const title = item.trim();
    return title
      ? {
          id: `trace-${index}`,
          title,
          status: "complete",
          children: [],
        }
      : null;
  }

  if (!isRecord(item)) {
    return null;
  }

  const title =
    readString(item, ["title", "label", "action", "name", "event_type"]) ??
    readString(item, ["kind", "type", "step"]) ??
    `Step ${index + 1}`;
  const kind = readString(item, ["kind", "type", "category"]);
  const childSource =
    item.children ??
    item.substeps ??
    item.steps ??
    (isRecord(item.trace) ? item.trace.steps : undefined);

  return {
    id: readString(item, ["id", "trace_id"]) ?? `${kind ?? "trace"}-${index}`,
    title,
    detail: readString(item, [
      "detail",
      "description",
      "summary",
      "message",
      "reason",
    ]),
    kind,
    status: normalizeStatus(item.status ?? item.state),
    input: item.input,
    output: item.output,
    metadata: item.metadata,
    children: Array.isArray(childSource)
      ? childSource
          .map((child, childIndex) => normalizeTraceItem(child, childIndex))
          .filter((child): child is ExecutionTraceStep => child !== null)
      : [],
  };
}

export function normalizeExecutionTrace(value: unknown): ExecutionTraceStep[] {
  const source = readTraceSource(value);
  if (!Array.isArray(source)) {
    return [];
  }
  return source
    .map((item, index) => normalizeTraceItem(item, index))
    .filter((item): item is ExecutionTraceStep => item !== null);
}

export function hasExecutionTrace(value: unknown) {
  return normalizeExecutionTrace(value).length > 0;
}

export function omitExecutionTrace(value: unknown): unknown {
  if (!isRecord(value)) {
    return value;
  }

  let changed = false;
  const clone: JsonRecord = { ...value };
  for (const key of TRACE_KEYS) {
    if (key in clone) {
      delete clone[key];
      changed = true;
    }
  }
  if (Array.isArray(clone.trace)) {
    delete clone.trace;
    changed = true;
  } else if (isRecord(clone.trace) && Array.isArray(clone.trace.steps)) {
    clone.trace = { ...clone.trace };
    delete (clone.trace as JsonRecord).steps;
    changed = true;
  }
  if (
    isRecord(clone.diagnostics) &&
    Array.isArray(clone.diagnostics.execution_trace)
  ) {
    clone.diagnostics = { ...clone.diagnostics };
    delete (clone.diagnostics as JsonRecord).execution_trace;
    changed = true;
  }

  return changed ? clone : value;
}
