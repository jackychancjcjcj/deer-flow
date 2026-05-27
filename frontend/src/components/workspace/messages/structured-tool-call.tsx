import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  WrenchIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { useMemo, useState } from "react";

import { ChainOfThoughtStep } from "@/components/ai-elements/chain-of-thought";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  buildStructuredToolCallDisplay,
  formatToolPayload,
  type JsonRecord,
} from "@/core/tools/structured-tool-call";
import { cn } from "@/lib/utils";

import { ToolExecutionTrace } from "./tool-execution-trace";

export function StructuredToolCall({
  id,
  name,
  args,
  result,
  fallbackLabel,
  renderLabel,
}: {
  id?: string;
  name: string;
  args: JsonRecord;
  result?: unknown;
  fallbackLabel?: string;
  renderLabel?: (label: ReactNode) => ReactNode;
}) {
  const display = useMemo(
    () =>
      buildStructuredToolCallDisplay({
        name,
        args,
        result,
        fallbackLabel,
      }),
    [args, fallbackLabel, name, result],
  );
  const Icon = display.failed
    ? AlertCircleIcon
    : display.hasResult
      ? CheckCircle2Icon
      : WrenchIcon;

  return (
    <ChainOfThoughtStep
      key={id}
      label={renderLabel ? renderLabel(display.title) : display.title}
      description={display.summary}
      icon={Icon}
      status={display.hasResult ? "complete" : "active"}
    >
      {display.hasTrace ? (
        <ToolExecutionTrace value={display.parsedResult} />
      ) : null}
      <RawToolPayload
        args={args}
        hasResult={display.hasResult}
        result={display.payloadResult}
      />
    </ChainOfThoughtStep>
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
        {formatToolPayload(value)}
      </pre>
    </div>
  );
}
