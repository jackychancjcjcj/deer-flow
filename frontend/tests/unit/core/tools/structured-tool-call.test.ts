import { expect, test } from "vitest";

import { buildStructuredToolCallDisplay } from "@/core/tools/structured-tool-call";

test("builds a structured display for generic tools with execution traces", () => {
  const display = buildStructuredToolCallDisplay({
    name: "mcp_memory_lookup",
    args: { query: "renewable subsidies" },
    fallbackLabel: 'Use "mcp_memory_lookup" tool',
    result: {
      ok: true,
      metadata: {
        provider: "mcp",
        tool_label: "Memory lookup",
      },
      display_hint: {
        title: "3 matching notes",
      },
      execution_trace: [
        {
          title: "Query vector index",
          input: { query: "renewable subsidies" },
          output: { matches: 3 },
        },
      ],
      results: [{ title: "Policy memo" }],
    },
  });

  expect(display.title).toBe("MCP · Memory lookup · 3 matching notes");
  expect(display.hasTrace).toBe(true);
  expect(display.summary).toBe("1 arg · 1 result · renewable subsidies");
  expect(display.payloadResult).toEqual({
    ok: true,
    metadata: {
      provider: "mcp",
      tool_label: "Memory lookup",
    },
    display_hint: {
      title: "3 matching notes",
    },
    results: [{ title: "Policy memo" }],
  });
});

test("keeps ordinary tools without traces on their fallback label", () => {
  const result = {
    ok: true,
    value: 42,
  };
  const display = buildStructuredToolCallDisplay({
    name: "plain_tool",
    args: {},
    fallbackLabel: 'Use "plain_tool" tool',
    result,
  });

  expect(display.title).toBe('Use "plain_tool" tool');
  expect(display.hasTrace).toBe(false);
  expect(display.summary).toBe("no input parameters · ok · 2 fields");
  expect(display.payloadResult).toBe(result);
});

test("displays new Chuanliu-style tool names through generic inference", () => {
  const display = buildStructuredToolCallDisplay({
    name: "chuanliu_new_route_optimizer",
    args: { regions: ["hangzhou", "suzhou"] },
    fallbackLabel: 'Use "chuanliu_new_route_optimizer" tool',
    result: {
      ok: true,
      display_hint: {
        title: "Route optimization",
      },
      execution_trace: [{ title: "Evaluate candidate route" }],
    },
  });

  expect(display.title).toBe(
    "Chuanliu new route optimizer · Route optimization",
  );
  expect(display.hasTrace).toBe(true);
  expect(display.detail).toBe("2 regions");
});
