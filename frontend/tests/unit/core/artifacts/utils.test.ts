import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const ENV_KEYS = [
  "NEXT_PUBLIC_BACKEND_BASE_URL",
  "NEXT_PUBLIC_STATIC_WEBSITE_ONLY",
] as const;

type EnvSnapshot = Partial<
  Record<(typeof ENV_KEYS)[number], string | undefined>
>;

function snapshotEnv(): EnvSnapshot {
  const snapshot: EnvSnapshot = {};
  for (const key of ENV_KEYS) {
    snapshot[key] = process.env[key];
  }
  return snapshot;
}

function setEnv(key: (typeof ENV_KEYS)[number], value: string | undefined) {
  const env = process.env as Record<string, string | undefined>;
  if (value === undefined) {
    delete env[key];
  } else {
    env[key] = value;
  }
}

function restoreEnv(snapshot: EnvSnapshot) {
  for (const key of ENV_KEYS) {
    setEnv(key, snapshot[key]);
  }
}

async function loadFreshArtifactUtils() {
  vi.resetModules();
  return await import("@/core/artifacts/utils");
}

describe("artifact URL helpers", () => {
  let saved: EnvSnapshot;

  beforeEach(() => {
    saved = snapshotEnv();
    setEnv("NEXT_PUBLIC_BACKEND_BASE_URL", undefined);
    setEnv("NEXT_PUBLIC_STATIC_WEBSITE_ONLY", undefined);
  });

  afterEach(() => {
    restoreEnv(saved);
  });

  test("maps static demo artifact paths to bundled public files", async () => {
    setEnv("NEXT_PUBLIC_STATIC_WEBSITE_ONLY", "true");

    const { resolveArtifactURL, urlOfArtifact } =
      await loadFreshArtifactUtils();

    expect(
      urlOfArtifact({
        filepath: "/mnt/user-data/outputs/index.html",
        threadId: "thread-1",
      }),
    ).toBe("/demo/threads/thread-1/user-data/outputs/index.html");
    expect(
      resolveArtifactURL("/mnt/user-data/outputs/style.css", "thread-1"),
    ).toBe("/demo/threads/thread-1/user-data/outputs/style.css");
  });

  test("extracts output artifact paths from nested messages", async () => {
    const { extractOutputArtifactPaths } = await loadFreshArtifactUtils();

    expect(
      extractOutputArtifactPaths({
        messages: [
          {
            content:
              "cp report.md /mnt/user-data/outputs/report.md && echo done",
          },
          {
            tool_calls: [
              {
                args: {
                  command:
                    "cat /mnt/user-data/outputs/chart.csv; /mnt/user-data/outputs/report.md",
                },
              },
            ],
          },
        ],
      }),
    ).toEqual([
      "/mnt/user-data/outputs/report.md",
      "/mnt/user-data/outputs/chart.csv",
    ]);
  });

  test("resolves empty markdown delivery links to known output artifacts", async () => {
    const { resolveMarkdownArtifactPath } = await loadFreshArtifactUtils();

    expect(
      resolveMarkdownArtifactPath({
        href: "",
        text: "天河区五一24小时客流二开评估报告_v0.1-draft.md",
        knownArtifacts: [
          "/mnt/user-data/outputs/tianhe_hourly_flow_secondary_dev_assessment.md",
        ],
      }),
    ).toBe(
      "/mnt/user-data/outputs/tianhe_hourly_flow_secondary_dev_assessment.md",
    );
  });

  test("keeps external links out of artifact resolution", async () => {
    const { resolveMarkdownArtifactPath } = await loadFreshArtifactUtils();

    expect(
      resolveMarkdownArtifactPath({
        href: "https://example.com/report.md",
        text: "report.md",
        knownArtifacts: ["/mnt/user-data/outputs/report.md"],
      }),
    ).toBeNull();
  });
});
