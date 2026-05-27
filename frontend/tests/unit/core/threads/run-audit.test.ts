import { expect, test } from "vitest";

import { buildRunAuditSteps } from "@/core/threads/run-audit";
import type { RunEvent } from "@/core/threads/types";

function event(partial: Partial<RunEvent>): RunEvent {
  return {
    thread_id: "thread-1",
    run_id: "run-1",
    event_type: "tool.start",
    category: "tool",
    content: {},
    metadata: {},
    created_at: "2026-05-27T00:00:00.000Z",
    ...partial,
  };
}

test("builds completed tool audit steps from start and end events", () => {
  const steps = buildRunAuditSteps([
    event({
      seq: 1,
      event_type: "tool.start",
      content: {
        tool_run_id: "lc-run-1",
        name: "read_file",
        input: { path: "/tmp/SKILL.md" },
      },
      metadata: { caller: "lead_agent" },
    }),
    event({
      seq: 2,
      event_type: "tool.end",
      content: {
        tool_run_id: "lc-run-1",
        name: "read_file",
        duration_ms: 12,
        output: { type: "tool_message", content: "loaded" },
      },
      metadata: { caller: "lead_agent" },
    }),
  ]);

  expect(steps).toEqual([
    {
      id: "lc-run-1",
      title: "Ran read file",
      detail: "tool.end · 12 ms",
      status: "complete",
      input: { path: "/tmp/SKILL.md" },
      output: { type: "tool_message", content: "loaded" },
      metadata: { caller: "lead_agent" },
    },
  ]);
});

test("keeps running tool audit steps visible before a result arrives", () => {
  const steps = buildRunAuditSteps([
    event({
      seq: 1,
      event_type: "tool.start",
      content: {
        tool_run_id: "lc-run-2",
        name: "llm_wiki_search",
        input: { query: "客流口径" },
      },
    }),
  ]);

  expect(steps).toMatchObject([
    {
      id: "lc-run-2",
      title: "Running llm wiki search",
      status: "active",
      input: { query: "客流口径" },
    },
  ]);
});

test("marks tool errors as failed and prefers the error observation", () => {
  const steps = buildRunAuditSteps([
    event({
      seq: 3,
      event_type: "tool.error",
      content: {
        tool_run_id: "lc-run-3",
        name: "web_fetch",
        duration_ms: 50,
        error: "timeout",
      },
      metadata: { error_type: "TimeoutError" },
    }),
    event({
      seq: 1,
      event_type: "tool.start",
      content: {
        tool_run_id: "lc-run-3",
        name: "web_fetch",
        input: { url: "https://example.com" },
      },
    }),
  ]);

  expect(steps).toEqual([
    {
      id: "lc-run-3",
      title: "Failed web fetch",
      detail: "tool.error · 50 ms",
      status: "failed",
      input: { url: "https://example.com" },
      output: "timeout",
      metadata: { error_type: "TimeoutError" },
    },
  ]);
});

test("includes middleware and run error audit steps without tool assumptions", () => {
  const steps = buildRunAuditSteps([
    event({
      seq: 1,
      event_type: "middleware:safety_termination",
      category: "middleware",
      content: {
        name: "SafetyFinishReasonMiddleware",
        action: "terminate_loop",
        changes: { stopped: true },
      },
    }),
    event({
      seq: 2,
      event_type: "run.error",
      category: "error",
      content: "boom",
      metadata: { error_type: "RuntimeError" },
    }),
  ]);

  expect(steps).toEqual([
    {
      id: "middleware:safety_termination-1",
      title: "terminate_loop",
      detail: "SafetyFinishReasonMiddleware",
      status: "complete",
      output: { stopped: true },
      metadata: {},
    },
    {
      id: "run.error-2",
      title: "Run failed",
      detail: "run.error",
      status: "failed",
      output: "boom",
      metadata: { error_type: "RuntimeError" },
    },
  ]);
});
