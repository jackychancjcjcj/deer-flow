import type { RunEvent } from "./types";

export type AuditStatus = "active" | "complete" | "failed";

export interface AuditStep {
  id: string;
  title: string;
  detail?: string;
  status: AuditStatus;
  input?: unknown;
  output?: unknown;
  metadata?: unknown;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function eventOrder(event: RunEvent) {
  if (typeof event.seq === "number") {
    return event.seq;
  }
  return Date.parse(event.created_at) || 0;
}

function toolEventKey(event: RunEvent, index: number) {
  const content = isRecord(event.content) ? event.content : {};
  const toolRunId = readString(content, ["tool_run_id", "toolRunId"]);
  return toolRunId ?? `${event.event_type}-${index}`;
}

function formatName(name: string | undefined) {
  if (!name || name === "unknown") {
    return "tool";
  }
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildToolSteps(events: RunEvent[]) {
  const byRunId = new Map<
    string,
    { start?: RunEvent; end?: RunEvent; error?: RunEvent }
  >();

  events
    .filter((event) => event.event_type.startsWith("tool."))
    .forEach((event, index) => {
      const key = toolEventKey(event, index);
      const current = byRunId.get(key) ?? {};
      if (event.event_type === "tool.start") {
        current.start = event;
      } else if (event.event_type === "tool.end") {
        current.end = event;
      } else if (event.event_type === "tool.error") {
        current.error = event;
      }
      byRunId.set(key, current);
    });

  return Array.from(byRunId.entries())
    .map(([id, group]): AuditStep => {
      const terminal = group.error ?? group.end;
      const source = terminal ?? group.start;
      const startContent = isRecord(group.start?.content)
        ? group.start.content
        : {};
      const terminalContent = isRecord(terminal?.content)
        ? terminal.content
        : {};
      const name = formatName(
        readString(terminalContent, ["name"]) ??
          readString(startContent, ["name"]),
      );
      const duration = terminalContent.duration_ms;
      const detailParts = [
        terminal?.event_type ?? group.start?.event_type,
        typeof duration === "number" ? `${duration} ms` : undefined,
      ].filter(Boolean);

      return {
        id,
        title: group.error
          ? `Failed ${name}`
          : group.end
            ? `Ran ${name}`
            : `Running ${name}`,
        detail: detailParts.join(" · "),
        status: group.error ? "failed" : group.end ? "complete" : "active",
        input: startContent.input,
        output: terminalContent.output ?? terminalContent.error,
        metadata: source?.metadata,
      };
    })
    .sort((left, right) => {
      const leftEvent =
        byRunId.get(left.id)?.start ?? byRunId.get(left.id)?.end;
      const rightEvent =
        byRunId.get(right.id)?.start ?? byRunId.get(right.id)?.end;
      return (
        (leftEvent ? eventOrder(leftEvent) : 0) -
        (rightEvent ? eventOrder(rightEvent) : 0)
      );
    });
}

function buildMiddlewareSteps(events: RunEvent[]): AuditStep[] {
  return events
    .filter((event) => event.category === "middleware")
    .map((event, index) => {
      const content = isRecord(event.content) ? event.content : {};
      const name = readString(content, ["name"]) ?? event.event_type;
      const action = readString(content, ["action"]) ?? "middleware action";
      return {
        id: `${event.event_type}-${event.seq ?? index}`,
        title: action,
        detail: name,
        status: "complete",
        output: content.changes,
        metadata: event.metadata,
      };
    });
}

function buildErrorSteps(events: RunEvent[]): AuditStep[] {
  return events
    .filter(
      (event) =>
        event.event_type === "run.error" || event.event_type === "llm.error",
    )
    .map((event, index) => ({
      id: `${event.event_type}-${event.seq ?? index}`,
      title:
        event.event_type === "run.error" ? "Run failed" : "Model call failed",
      detail: event.event_type,
      status: "failed" as const,
      output: event.content,
      metadata: event.metadata,
    }));
}

export function buildRunAuditSteps(events: RunEvent[]): AuditStep[] {
  const sorted = [...events].sort(
    (left, right) => eventOrder(left) - eventOrder(right),
  );
  return [
    ...buildToolSteps(sorted),
    ...buildMiddlewareSteps(sorted),
    ...buildErrorSteps(sorted),
  ];
}
