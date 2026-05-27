import { expect, test } from "vitest";

import {
  hasExecutionTrace,
  normalizeExecutionTrace,
  omitExecutionTrace,
} from "@/core/tools/execution-trace";

test("normalizes execution_trace arrays into displayable steps", () => {
  const value = {
    ok: true,
    execution_trace: [
      {
        kind: "skill.read",
        title: "Read Skill definition",
        detail: "loaded SKILL.md",
        input: { path: "skills/custom/demo/SKILL.md" },
        output: { workflow_steps: 8 },
      },
      {
        kind: "wiki.search",
        status: "running",
        label: "Search local wiki",
        children: ["rank markdown hits"],
      },
    ],
  };

  expect(hasExecutionTrace(value)).toBe(true);
  expect(normalizeExecutionTrace(value)).toEqual([
    {
      id: "skill.read-0",
      kind: "skill.read",
      title: "Read Skill definition",
      detail: "loaded SKILL.md",
      status: "complete",
      input: { path: "skills/custom/demo/SKILL.md" },
      output: { workflow_steps: 8 },
      metadata: undefined,
      children: [],
    },
    {
      id: "wiki.search-1",
      kind: "wiki.search",
      title: "Search local wiki",
      detail: undefined,
      status: "active",
      input: undefined,
      output: undefined,
      metadata: undefined,
      children: [
        {
          id: "trace-0",
          title: "rank markdown hits",
          status: "complete",
          children: [],
        },
      ],
    },
  ]);
});

test("omits trace payload from the main result preview", () => {
  const value = {
    ok: true,
    result: "done",
    execution_trace: [{ title: "internal step" }],
  };

  expect(omitExecutionTrace(value)).toEqual({
    ok: true,
    result: "done",
  });
});
