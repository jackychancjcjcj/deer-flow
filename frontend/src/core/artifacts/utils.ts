import { getBackendBaseURL } from "../config";
import { isStaticWebsiteOnly } from "../static-mode";
import type { AgentThread } from "../threads";

const ARTIFACT_FILE_EXTENSION_RE =
  /\.(?:md|markdown|txt|csv|tsv|json|xlsx|xls|docx|pptx|pdf|html|zip|png|jpe?g|gif|svg|webp)$/i;
const OUTPUT_PATH_RE = /\/mnt\/user-data\/outputs\/[^\s"'<>`)]+/g;

export function urlOfArtifact({
  filepath,
  threadId,
  download = false,
  isMock = false,
}: {
  filepath: string;
  threadId: string;
  download?: boolean;
  isMock?: boolean;
}) {
  if (isStaticWebsiteOnly()) {
    return staticDemoArtifactURL({ filepath, threadId, download });
  }
  if (isMock) {
    return `${getBackendBaseURL()}/mock/api/threads/${threadId}/artifacts${filepath}${download ? "?download=true" : ""}`;
  }
  return `${getBackendBaseURL()}/api/threads/${threadId}/artifacts${filepath}${download ? "?download=true" : ""}`;
}

export function extractArtifactsFromThread(thread: AgentThread) {
  return thread.values.artifacts ?? [];
}

export function resolveArtifactURL(absolutePath: string, threadId: string) {
  if (isStaticWebsiteOnly()) {
    return staticDemoArtifactURL({ filepath: absolutePath, threadId });
  }
  return `${getBackendBaseURL()}/api/threads/${threadId}/artifacts${absolutePath}`;
}

export function extractOutputArtifactPaths(value: unknown): string[] {
  const seen = new Set<string>();
  const paths: string[] = [];
  const visit = (item: unknown) => {
    if (typeof item === "string") {
      for (const match of item.matchAll(OUTPUT_PATH_RE)) {
        const path = cleanArtifactPath(match[0]);
        if (!seen.has(path)) {
          seen.add(path);
          paths.push(path);
        }
      }
      return;
    }
    if (Array.isArray(item)) {
      item.forEach(visit);
      return;
    }
    if (item && typeof item === "object") {
      Object.values(item as Record<string, unknown>).forEach(visit);
    }
  };
  visit(value);
  return paths;
}

export function resolveMarkdownArtifactPath({
  href,
  text,
  knownArtifacts = [],
}: {
  href?: string;
  text?: string;
  knownArtifacts?: string[];
}) {
  const cleanedHref = href?.trim() ?? "";
  if (cleanedHref.startsWith("/mnt/user-data/outputs/")) {
    return cleanArtifactPath(cleanedHref);
  }
  if (cleanedHref.startsWith("/mnt/")) {
    return cleanArtifactPath(cleanedHref);
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(cleanedHref)) {
    return null;
  }

  const candidateName = decodeURIComponent(
    (text ?? cleanedHref).trim().replace(/^\.?\//, ""),
  );
  if (!ARTIFACT_FILE_EXTENSION_RE.test(candidateName)) {
    return null;
  }

  const candidates = knownArtifacts.filter((path) =>
    path.startsWith("/mnt/user-data/outputs/"),
  );
  const exact = candidates.find((path) => basename(path) === candidateName);
  if (exact) {
    return exact;
  }

  const extension = extensionOf(candidateName);
  const sameExtension = candidates.filter(
    (path) => extensionOf(path) === extension,
  );
  if (sameExtension.length === 1) {
    return sameExtension[0]!;
  }

  return `/mnt/user-data/outputs/${candidateName}`;
}

function staticDemoArtifactURL({
  filepath,
  threadId,
  download = false,
}: {
  filepath: string;
  threadId: string;
  download?: boolean;
}) {
  const demoPath = filepath.replace(/^\/mnt\//, "/");
  return `${getBackendBaseURL()}/demo/threads/${threadId}${demoPath}${download ? "?download=true" : ""}`;
}

function basename(path: string) {
  return path.split("/").pop() ?? path;
}

function extensionOf(path: string) {
  const name = basename(path);
  const dotIndex = name.lastIndexOf(".");
  return dotIndex >= 0 ? name.slice(dotIndex).toLowerCase() : "";
}

function cleanArtifactPath(path: string) {
  return path.replace(/[，。；;,.、]+$/u, "");
}
