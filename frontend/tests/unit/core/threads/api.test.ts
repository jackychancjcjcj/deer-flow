import { beforeEach, expect, test, vi } from "vitest";

const fetchWithAuth = vi.fn();

vi.mock("@/core/api/fetcher", () => ({
  fetch: fetchWithAuth,
}));

beforeEach(() => {
  fetchWithAuth.mockReset();
});

test("fetchThreadTokenUsage uses shared auth fetch without JSON GET headers", async () => {
  fetchWithAuth.mockResolvedValue({
    ok: true,
    json: async () => ({
      thread_id: "thread-1",
      total_input_tokens: 3,
      total_output_tokens: 4,
      total_tokens: 7,
      total_runs: 1,
      by_model: { unknown: { tokens: 7, runs: 1 } },
      by_caller: {
        lead_agent: 0,
        subagent: 0,
        middleware: 0,
      },
    }),
  });

  const { fetchThreadTokenUsage } = await import("@/core/threads/api");

  await expect(fetchThreadTokenUsage("thread-1")).resolves.toMatchObject({
    thread_id: "thread-1",
    total_tokens: 7,
  });

  expect(fetchWithAuth).toHaveBeenCalledWith(
    expect.stringContaining("/api/threads/thread-1/token-usage"),
    {
      method: "GET",
    },
  );
});

test("fetchThreadTokenUsage returns null for unavailable token usage", async () => {
  fetchWithAuth.mockResolvedValue({
    ok: false,
    status: 404,
  });

  const { fetchThreadTokenUsage } = await import("@/core/threads/api");

  await expect(fetchThreadTokenUsage("thread-1")).resolves.toBeNull();
});

test("fetchRunEvents loads run audit events with optional filters", async () => {
  fetchWithAuth.mockResolvedValue({
    ok: true,
    json: async () => [
      {
        thread_id: "thread-1",
        run_id: "run-1",
        event_type: "tool.start",
        category: "tool",
        content: { name: "read_file" },
        metadata: {},
        created_at: "2026-05-27T00:00:00Z",
      },
    ],
  });

  const { fetchRunEvents } = await import("@/core/threads/api");

  await expect(
    fetchRunEvents("thread-1", "run-1", {
      eventTypes: ["tool.start", "tool.end"],
      limit: 100,
    }),
  ).resolves.toHaveLength(1);

  expect(fetchWithAuth).toHaveBeenCalledWith(
    expect.stringContaining(
      "/api/threads/thread-1/runs/run-1/events?event_types=tool.start%2Ctool.end&limit=100",
    ),
    {
      method: "GET",
    },
  );
});

test("fetchRunEvents returns empty list when events are unavailable", async () => {
  fetchWithAuth.mockResolvedValue({
    ok: false,
    status: 404,
  });

  const { fetchRunEvents } = await import("@/core/threads/api");

  await expect(fetchRunEvents("thread-1", "run-1")).resolves.toEqual([]);
});
