import {
  AlertCircleIcon,
  CheckCircle2Icon,
  ChevronRightIcon,
  CircleDashedIcon,
  WrenchIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { buildRunAuditSteps, type AuditStep } from "@/core/threads/run-audit";
import type { RunEvent } from "@/core/threads/types";
import { cn } from "@/lib/utils";

function formatPayload(value: unknown) {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value, null, 2);
}

function AuditPayload({ label, value }: { label: string; value: unknown }) {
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

function AuditStepRow({ step }: { step: AuditStep }) {
  const [open, setOpen] = useState(false);
  const Icon =
    step.status === "failed"
      ? AlertCircleIcon
      : step.status === "active"
        ? CircleDashedIcon
        : CheckCircle2Icon;
  const expandable =
    step.input !== undefined ||
    step.output !== undefined ||
    step.metadata !== undefined;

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
            : step.status === "active"
              ? "text-foreground"
              : "text-muted-foreground",
        )}
      />
      <div className="min-w-0 flex-1">
        <div className="text-foreground truncate text-xs">{step.title}</div>
        {step.detail ? (
          <div className="text-muted-foreground truncate text-[11px]">
            {step.detail}
          </div>
        ) : null}
      </div>
    </div>
  );

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      {expandable ? (
        <CollapsibleTrigger className="w-full">{content}</CollapsibleTrigger>
      ) : (
        content
      )}
      <CollapsibleContent className="mt-2 space-y-2">
        <AuditPayload label="Context" value={step.input} />
        <AuditPayload label="Observation" value={step.output} />
        <AuditPayload label="Metadata" value={step.metadata} />
      </CollapsibleContent>
    </Collapsible>
  );
}

export function RunAuditTrace({ events }: { events?: RunEvent[] }) {
  const steps = useMemo(() => buildRunAuditSteps(events ?? []), [events]);

  if (steps.length === 0) {
    return null;
  }

  return (
    <div className="mt-3 space-y-2">
      <div className="text-muted-foreground flex items-center gap-1 text-[11px] font-medium uppercase">
        <WrenchIcon className="size-3" />
        Actual execution
      </div>
      <div className="space-y-2">
        {steps.map((step) => (
          <AuditStepRow key={step.id} step={step} />
        ))}
      </div>
    </div>
  );
}
