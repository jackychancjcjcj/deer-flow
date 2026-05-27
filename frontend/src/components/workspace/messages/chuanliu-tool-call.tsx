import {
  AlertCircleIcon,
  ChevronRightIcon,
  CheckCircle2Icon,
  WrenchIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { ChainOfThoughtStep } from "@/components/ai-elements/chain-of-thought";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { omitExecutionTrace } from "@/core/tools/execution-trace";
import { cn } from "@/lib/utils";

import { ToolExecutionTrace } from "./tool-execution-trace";

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseJsonText(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function unwrapMcpResult(result: unknown): unknown {
  if (typeof result === "string") {
    return parseJsonText(result);
  }

  if (Array.isArray(result)) {
    const textParts = result
      .map((item) =>
        isRecord(item) && typeof item.text === "string" ? item.text : null,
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

function summarizeValue(value: unknown): string {
  if (value === undefined || value === null) {
    return "no result";
  }
  if (typeof value === "string") {
    return value.trim() ? `${value.length} chars` : "empty text";
  }
  if (Array.isArray(value)) {
    return `${value.length} items`;
  }
  if (isRecord(value)) {
    if (Array.isArray(value.results)) {
      return `${value.results.length} result${value.results.length === 1 ? "" : "s"}`;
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
            : null;
    return [status, `${keys.length} fields`].filter(Boolean).join(" · ");
  }
  return typeof value;
}

function formatJson(value: unknown): string {
  if (isRecord(value) && Object.keys(value).length === 0) {
    return "(no input parameters)";
  }
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2);
}

function displayHintTitle(value: unknown): string | null {
  if (!isRecord(value) || !isRecord(value.display_hint)) {
    return null;
  }
  const title = value.display_hint.title;
  return typeof title === "string" && title.trim() ? title.trim() : null;
}

const FRIENDLY_TOOL_LABELS: Record<string, string> = {
  chuanliu_search_knowledge: "Search knowledge",
  chuanliu_read_knowledge_page: "Read knowledge page",
  chuanliu_list_location_mcp_capabilities: "List location MCP capabilities",
  chuanliu_check_location_data_compliance: "Check location data compliance",
  chuanliu_query_location_aggregate: "Query location aggregate rows",
};

function toolActionLabel(name: string, parsed: unknown) {
  const label = FRIENDLY_TOOL_LABELS[name] ?? name;
  const hintTitle = displayHintTitle(parsed);
  if (hintTitle) {
    return `MCP · ${label} · ${hintTitle}`;
  }

  const blocked = isRecord(parsed) && parsed.ok === false;
  if (blocked) {
    return `MCP · ${label} · blocked`;
  }
  return `MCP · ${label}`;
}

function primaryArgument(args: JsonRecord) {
  const preferredKeys = [
    "query",
    "path",
    "regions",
    "indicators",
    "time_range",
    "purpose",
  ];
  for (const key of preferredKeys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) {
      return value;
    }
    if (Array.isArray(value) && value.length > 0) {
      return `${value.length} ${key}`;
    }
  }
  return null;
}

export function ChuanliuToolCall({
  id,
  name,
  args,
  result,
}: {
  id?: string;
  name: string;
  args: JsonRecord;
  result?: unknown;
}) {
  const [open, setOpen] = useState(false);
  const parsed = useMemo(() => unwrapMcpResult(result), [result]);
  const payloadWithoutTrace = useMemo(
    () => omitExecutionTrace(parsed),
    [parsed],
  );
  const hasResult = parsed !== undefined && parsed !== null;
  const argCount = Object.keys(args).length;
  const resultSummary = hasResult ? summarizeValue(parsed) : "running";
  const detail = primaryArgument(args);
  const failed = isRecord(parsed) && parsed.ok === false;
  const inputSummary =
    argCount === 0
      ? "no input parameters"
      : `${argCount} arg${argCount === 1 ? "" : "s"}`;

  return (
    <ChainOfThoughtStep
      key={id}
      label={
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger className="group flex w-full min-w-0 items-start gap-2 text-left">
            <ChevronRightIcon
              className={cn(
                "mt-0.5 size-3 shrink-0 transition-transform",
                open && "rotate-90",
              )}
            />
            <div className="min-w-0 flex-1">
              <div className="text-foreground truncate">
                {toolActionLabel(name, parsed)}
              </div>
              <div className="text-muted-foreground truncate text-xs">
                {inputSummary} · {resultSummary}
                {detail ? ` · ${detail}` : ""}
              </div>
            </div>
          </CollapsibleTrigger>
          <CollapsibleContent className="mt-2 space-y-2">
            <ToolExecutionTrace value={parsed} />
            <RawToolPayload
              args={args}
              hasResult={hasResult}
              result={payloadWithoutTrace}
            />
          </CollapsibleContent>
        </Collapsible>
      }
      icon={
        failed ? AlertCircleIcon : hasResult ? CheckCircle2Icon : WrenchIcon
      }
      status={hasResult ? "complete" : "active"}
    />
  );
}

function RawToolPayload({
  args,
  hasResult,
  result,
}: {
  args: JsonRecord;
  hasResult: boolean;
  result: unknown;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-xs">
        <ChevronRightIcon
          className={cn("size-3 transition-transform", open && "rotate-90")}
        />
        Raw payload
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-2">
        <ToolPayload title="Arguments" value={args} />
        {hasResult ? (
          <ToolPayload title="Result" value={result} />
        ) : (
          <div className="text-muted-foreground text-xs">
            Waiting for tool result...
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

function ToolPayload({ title, value }: { title: string; value: unknown }) {
  return (
    <div className="space-y-1">
      <div className="text-muted-foreground text-[11px] font-medium uppercase">
        {title}
      </div>
      <pre className="bg-muted/40 border-border/70 max-h-64 overflow-auto rounded-md border p-2 text-xs leading-relaxed">
        {formatJson(value)}
      </pre>
    </div>
  );
}
