import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  CircleDashedIcon,
  Clock3Icon,
} from "lucide-react";
import { useMemo, useState } from "react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  normalizeExecutionTrace,
  type ExecutionTraceStep,
} from "@/core/tools/execution-trace";
import { cn } from "@/lib/utils";

function formatPayload(value: unknown) {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2);
}

function hasPayload(step: ExecutionTraceStep) {
  return (
    step.input !== undefined ||
    step.output !== undefined ||
    step.metadata !== undefined ||
    step.children.length > 0
  );
}

function statusIcon(step: ExecutionTraceStep) {
  if (step.status === "failed") {
    return AlertCircleIcon;
  }
  if (step.status === "active") {
    return CircleDashedIcon;
  }
  if (step.status === "pending") {
    return Clock3Icon;
  }
  return CheckCircle2Icon;
}

function TracePayload({ label, value }: { label: string; value: unknown }) {
  if (value === undefined) {
    return null;
  }

  return (
    <div className="space-y-1">
      <div className="text-muted-foreground text-[10px] font-medium uppercase">
        {label}
      </div>
      <pre className="bg-muted/40 border-border/70 max-h-48 overflow-auto rounded-md border p-2 text-xs leading-relaxed">
        {formatPayload(value)}
      </pre>
    </div>
  );
}

function TraceNode({
  step,
  depth = 0,
}: {
  step: ExecutionTraceStep;
  depth?: number;
}) {
  const [open, setOpen] = useState(false);
  const Icon = statusIcon(step);
  const expandable = hasPayload(step);

  const content = (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-start gap-2 text-left",
        expandable && "cursor-pointer",
      )}
    >
      {expandable ? (
        <ChevronRightIcon
          className={cn(
            "text-muted-foreground mt-0.5 size-3 shrink-0 transition-transform",
            open && "rotate-90",
          )}
        />
      ) : (
        <span className="w-3 shrink-0" />
      )}
      <Icon
        className={cn(
          "mt-0.5 size-3.5 shrink-0",
          step.status === "failed"
            ? "text-destructive"
            : step.status === "complete"
              ? "text-muted-foreground"
              : "text-foreground",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-foreground truncate text-xs">{step.title}</div>
        {Boolean(step.detail ?? step.kind) && (
          <div className="text-muted-foreground truncate text-[11px]">
            {[step.kind ?? "", step.detail ?? ""].filter(Boolean).join(" · ")}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className={cn(depth > 0 && "border-border/70 ml-4 border-l pl-3")}>
      <Collapsible open={open} onOpenChange={setOpen}>
        {expandable ? (
          <CollapsibleTrigger className="w-full">{content}</CollapsibleTrigger>
        ) : (
          content
        )}
        <CollapsibleContent className="mt-2 space-y-2">
          <TracePayload label="Context" value={step.input} />
          <TracePayload label="Observation" value={step.output} />
          <TracePayload label="Metadata" value={step.metadata} />
          {step.children.map((child) => (
            <TraceNode key={child.id} step={child} depth={depth + 1} />
          ))}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

export function ToolExecutionTrace({ value }: { value: unknown }) {
  const steps = useMemo(() => normalizeExecutionTrace(value), [value]);
  const [open, setOpen] = useState(false);

  if (steps.length === 0) {
    return null;
  }

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <CollapsibleTrigger className="text-muted-foreground hover:text-foreground flex items-center gap-1 text-[11px] font-medium uppercase">
        <ChevronRightIcon
          className={cn("size-3 transition-transform", open && "rotate-90")}
        />
        Execution trace
        <span className="font-normal normal-case">
          ({steps.length} {steps.length === 1 ? "step" : "steps"})
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-2 space-y-2">
        {steps.map((step) => (
          <TraceNode key={step.id} step={step} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
