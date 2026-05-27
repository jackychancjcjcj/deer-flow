import { fetch as fetchWithAuth } from "@/core/api/fetcher";
import { getBackendBaseURL } from "@/core/config";

import type { RunEvent, ThreadTokenUsageResponse } from "./types";

export async function fetchThreadTokenUsage(
  threadId: string,
): Promise<ThreadTokenUsageResponse | null> {
  const response = await fetchWithAuth(
    `${getBackendBaseURL()}/api/threads/${encodeURIComponent(threadId)}/token-usage`,
    {
      method: "GET",
    },
  );

  if (!response.ok) {
    if (response.status === 403 || response.status === 404) {
      return null;
    }
    throw new Error("Failed to load thread token usage.");
  }

  return (await response.json()) as ThreadTokenUsageResponse;
}

export async function fetchRunEvents(
  threadId: string,
  runId: string,
  options: { eventTypes?: string[]; limit?: number } = {},
): Promise<RunEvent[]> {
  const params = new URLSearchParams();
  if (options.eventTypes?.length) {
    params.set("event_types", options.eventTypes.join(","));
  }
  if (options.limit) {
    params.set("limit", String(options.limit));
  }

  const query = params.toString();
  const response = await fetchWithAuth(
    `${getBackendBaseURL()}/api/threads/${encodeURIComponent(threadId)}/runs/${encodeURIComponent(runId)}/events${query ? `?${query}` : ""}`,
    {
      method: "GET",
    },
  );

  if (!response.ok) {
    if (response.status === 403 || response.status === 404) {
      return [];
    }
    throw new Error("Failed to load run events.");
  }

  return (await response.json()) as RunEvent[];
}
