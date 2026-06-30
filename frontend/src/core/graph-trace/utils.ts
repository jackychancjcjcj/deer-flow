import type { Message } from "@langchain/langgraph-sdk";

import type {
  GraphTraceNodeState,
  KnowledgeGraphTraceResult,
  WikiGraphTrace,
  WikiGraphTraceEdge,
  WikiGraphTraceNode,
  WikiGraphTraceTimelineStep,
} from "./types";

export const GRAPH_TRACE_ARTIFACT_PREFIX = "graph-trace:";

export function buildGraphTraceArtifactUrl({
  toolCallId,
  messageId,
}: {
  toolCallId: string;
  messageId?: string;
}) {
  const params = new URLSearchParams();
  if (messageId) {
    params.set("message_id", messageId);
  }
  const query = params.toString();
  return `${GRAPH_TRACE_ARTIFACT_PREFIX}${encodeURIComponent(toolCallId)}${
    query ? `?${query}` : ""
  }`;
}

export function isGraphTraceArtifact(value: string | null | undefined) {
  return value?.startsWith(GRAPH_TRACE_ARTIFACT_PREFIX) ?? false;
}

export function parseGraphTraceArtifact(value: string) {
  if (!isGraphTraceArtifact(value)) {
    return null;
  }
  const raw = value.slice(GRAPH_TRACE_ARTIFACT_PREFIX.length);
  const [toolCallPart = "", query = ""] = raw.split("?");
  const toolCallId = decodeURIComponent(toolCallPart);
  if (!toolCallId) {
    return null;
  }
  const params = new URLSearchParams(query);
  return {
    toolCallId,
    messageId: params.get("message_id") ?? undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function textOrUndefined(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function numberOrUndefined(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function stringArray(value: unknown, allowed?: Set<string>) {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item) {
      continue;
    }
    if (allowed && !allowed.has(item)) {
      continue;
    }
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

function readTextContent(content: unknown): string | undefined {
  if (typeof content === "string") {
    return content;
  }
  if (!Array.isArray(content)) {
    return undefined;
  }
  const text = content
    .map((part) => {
      if (isRecord(part) && typeof part.text === "string") {
        return part.text;
      }
      return "";
    })
    .join("");
  return text || undefined;
}

function normalizeGraphTrace(value: unknown): WikiGraphTrace | null {
  if (!isRecord(value)) {
    return null;
  }
  if (!Array.isArray(value.nodes) || !Array.isArray(value.edges)) {
    return null;
  }

  const nodes: WikiGraphTraceNode[] = [];
  const nodeIds = new Set<string>();
  for (const rawNode of value.nodes) {
    if (!isRecord(rawNode)) {
      continue;
    }
    const id =
      textOrUndefined(rawNode.id) ??
      textOrUndefined(rawNode.path) ??
      textOrUndefined(rawNode.title);
    if (!id || nodeIds.has(id)) {
      continue;
    }
    const path = textOrUndefined(rawNode.path) ?? id;
    nodes.push({
      id,
      title: textOrUndefined(rawNode.title) ?? path ?? id,
      path,
      type: textOrUndefined(rawNode.type) ?? "unknown",
      link_count: numberOrUndefined(rawNode.link_count) ?? 0,
    });
    nodeIds.add(id);
  }

  const edges: WikiGraphTraceEdge[] = [];
  const edgeIds = new Set<string>();
  value.edges.forEach((rawEdge, index) => {
    if (!isRecord(rawEdge)) {
      return;
    }
    const source = textOrUndefined(rawEdge.source);
    const target = textOrUndefined(rawEdge.target);
    if (!source || !target || !nodeIds.has(source) || !nodeIds.has(target)) {
      return;
    }
    const relation = textOrUndefined(rawEdge.relation) ?? "related";
    const id =
      textOrUndefined(rawEdge.id) ??
      `${source}->${target}:${relation}:${index}`;
    if (edgeIds.has(id)) {
      return;
    }
    edges.push({
      id,
      source,
      target,
      weight: numberOrUndefined(rawEdge.weight) ?? 1,
      relation,
    });
    edgeIds.add(id);
  });

  const hitNodeIds = stringArray(value.hit_node_ids, nodeIds);
  const expandedNodeIds = stringArray(value.expanded_node_ids, nodeIds);
  const expandedEdgeIds = stringArray(value.expanded_edge_ids, edgeIds);
  const candidateNodeIds = stringArray(value.candidate_node_ids, nodeIds);
  const selectedEvidenceNodeIds = stringArray(
    value.selected_evidence_node_ids,
    nodeIds,
  );
  const candidateScores: Record<string, number> = {};
  if (isRecord(value.candidate_scores)) {
    for (const [nodeId, score] of Object.entries(value.candidate_scores)) {
      if (!nodeIds.has(nodeId)) {
        continue;
      }
      const numericScore = numberOrUndefined(score);
      if (numericScore !== undefined) {
        candidateScores[nodeId] = numericScore;
      }
    }
  }

  const timeline: WikiGraphTraceTimelineStep[] = Array.isArray(value.timeline)
    ? value.timeline
        .map((rawStep, index) => {
          if (!isRecord(rawStep)) {
            return null;
          }
          const phase = textOrUndefined(rawStep.phase) ?? `step-${index + 1}`;
          const step: WikiGraphTraceTimelineStep = {
            phase,
            title: textOrUndefined(rawStep.title) ?? phase,
            node_ids: stringArray(rawStep.node_ids, nodeIds),
            edge_ids: stringArray(rawStep.edge_ids, edgeIds),
          };
          const query = textOrUndefined(rawStep.query);
          if (query) {
            step.query = query;
          }
          return step;
        })
        .filter((step): step is WikiGraphTraceTimelineStep => step !== null)
    : [];
  const defaultTimeline: WikiGraphTraceTimelineStep[] = [
    { phase: "query", title: "图谱概览", node_ids: [], edge_ids: [] },
  ];
  if (hitNodeIds.length > 0) {
    defaultTimeline.push({
      phase: "hit",
      title: "命中知识节点",
      node_ids: hitNodeIds,
      edge_ids: [],
    });
  }
  if (expandedNodeIds.length > 0 || expandedEdgeIds.length > 0) {
    defaultTimeline.push({
      phase: "expand",
      title: "沿知识关系扩展",
      node_ids: expandedNodeIds,
      edge_ids: expandedEdgeIds,
    });
  }
  if (candidateNodeIds.length > 0 || selectedEvidenceNodeIds.length > 0) {
    defaultTimeline.push({
      phase: "context",
      title: "进入回答上下文",
      node_ids: selectedEvidenceNodeIds,
      edge_ids: expandedEdgeIds,
    });
  }

  return {
    nodes,
    edges,
    hit_node_ids: hitNodeIds,
    expanded_node_ids: expandedNodeIds,
    expanded_edge_ids: expandedEdgeIds,
    candidate_node_ids: candidateNodeIds,
    candidate_scores:
      Object.keys(candidateScores).length > 0 ? candidateScores : undefined,
    selected_evidence_node_ids: selectedEvidenceNodeIds,
    timeline: timeline.length ? timeline : defaultTimeline,
  };
}

function normalizeKnowledgeGraphTraceResult(
  value: unknown,
): KnowledgeGraphTraceResult | null {
  if (!isRecord(value) || value.capability_type !== "knowledge_lookup") {
    return null;
  }
  const graphTrace = normalizeGraphTrace(value.graph_trace);
  if (!graphTrace) {
    return null;
  }
  const results = Array.isArray(value.results)
    ? value.results
        .map((item) => {
          if (!isRecord(item)) {
            return null;
          }
          return {
            path: textOrUndefined(item.path),
            title: textOrUndefined(item.title),
            score: numberOrUndefined(item.score),
            snippet: textOrUndefined(item.snippet),
            content: textOrUndefined(item.content),
            content_preview: textOrUndefined(item.content_preview),
            source: textOrUndefined(item.source),
          };
        })
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
    : undefined;

  return {
    capability_type: "knowledge_lookup",
    provider: textOrUndefined(value.provider),
    query: textOrUndefined(value.query),
    source: textOrUndefined(value.source),
    note: textOrUndefined(value.note),
    results,
    graph_trace: graphTrace,
  };
}

export function isKnowledgeGraphTraceResult(
  value: unknown,
): value is KnowledgeGraphTraceResult {
  return normalizeKnowledgeGraphTraceResult(value) !== null;
}

export function parseKnowledgeGraphTraceResult(
  value: unknown,
): KnowledgeGraphTraceResult | null {
  if (typeof value !== "string") {
    return normalizeKnowledgeGraphTraceResult(value);
  }
  try {
    const parsed = JSON.parse(value) as unknown;
    return normalizeKnowledgeGraphTraceResult(parsed);
  } catch {
    return null;
  }
}

export function findGraphTraceResultForArtifact({
  artifact,
  messages,
}: {
  artifact: string;
  messages: Message[];
}) {
  const parsed = parseGraphTraceArtifact(artifact);
  if (!parsed) {
    return null;
  }
  for (const message of messages) {
    if (message.type === "tool" && message.tool_call_id === parsed.toolCallId) {
      const text = readTextContent(message.content);
      return parseKnowledgeGraphTraceResult(text);
    }
  }
  return null;
}

export interface GraphTraceArtifactItem {
  artifact: string;
  result: KnowledgeGraphTraceResult;
  title: string;
  subtitle: string;
  toolCallId: string;
}

export function extractGraphTraceArtifacts(
  messages: Message[],
): GraphTraceArtifactItem[] {
  const items: GraphTraceArtifactItem[] = [];
  for (const message of messages) {
    if (message.type !== "ai") {
      continue;
    }
    for (const toolCall of message.tool_calls ?? []) {
      const toolCallId = toolCall.id;
      if (!toolCallId) {
        continue;
      }
      const artifact = buildGraphTraceArtifactUrl({
        toolCallId,
        messageId: message.id,
      });
      const result = findGraphTraceResultForArtifact({ artifact, messages });
      if (!result) {
        continue;
      }
      items.push({
        artifact,
        result,
        title: "Wiki Graph Trace",
        subtitle:
          result.query ??
          `${result.graph_trace.nodes.length} nodes / ${result.graph_trace.edges.length} edges`,
        toolCallId,
      });
    }
  }
  return items;
}

export function getActiveGraphTraceSets(
  trace: WikiGraphTrace,
  activeTimelineIndex: number,
) {
  const hitNodes = new Set<string>();
  const expandedNodes = new Set<string>();
  const expandedEdges = new Set<string>();
  const candidateNodes = new Set<string>();
  const selectedNodes = new Set<string>();
  const steps = trace.timeline.slice(0, activeTimelineIndex + 1);

  for (const step of steps) {
    const phase = step.phase;
    if (phase === "hit") {
      for (const nodeId of step.node_ids.length
        ? step.node_ids
        : trace.hit_node_ids) {
        hitNodes.add(nodeId);
      }
    }
    if (phase === "expand") {
      for (const nodeId of step.node_ids.length
        ? step.node_ids
        : trace.expanded_node_ids) {
        expandedNodes.add(nodeId);
      }
      for (const edgeId of step.edge_ids.length
        ? step.edge_ids
        : trace.expanded_edge_ids) {
        expandedEdges.add(edgeId);
      }
    }
    if (phase === "candidate") {
      for (const nodeId of step.node_ids.length
        ? step.node_ids
        : trace.candidate_node_ids) {
        candidateNodes.add(nodeId);
      }
    }
    if (phase === "select" || phase === "context") {
      for (const nodeId of trace.candidate_node_ids) {
        candidateNodes.add(nodeId);
      }
      for (const nodeId of step.node_ids.length
        ? step.node_ids
        : trace.selected_evidence_node_ids) {
        selectedNodes.add(nodeId);
      }
      for (const edgeId of step.edge_ids) {
        expandedEdges.add(edgeId);
      }
    }
  }

  return {
    hitNodes,
    expandedNodes,
    expandedEdges,
    candidateNodes,
    selectedNodes,
  };
}

export function graphTraceNodeState({
  nodeId,
  trace,
  activeTimelineIndex,
}: {
  nodeId: string;
  trace: WikiGraphTrace;
  activeTimelineIndex: number;
}): GraphTraceNodeState {
  const sets = getActiveGraphTraceSets(trace, activeTimelineIndex);
  if (sets.selectedNodes.has(nodeId)) return "selected";
  if (sets.hitNodes.has(nodeId)) return "hit";
  if (sets.candidateNodes.has(nodeId)) return "candidate";
  if (sets.expandedNodes.has(nodeId)) return "expanded";
  return "default";
}

export interface RenderableGraphTraceEdge {
  id: string;
  source: string;
  target: string;
  edgeIds: string[];
  relations: string[];
  weight: number;
}

export function getRenderableGraphTraceEdges(
  trace: WikiGraphTrace,
): RenderableGraphTraceEdge[] {
  const groups = new Map<string, RenderableGraphTraceEdge>();

  function pairKey(edge: WikiGraphTraceEdge) {
    const pair = [edge.source, edge.target].sort();
    return JSON.stringify(pair);
  }

  for (const edge of trace.edges) {
    const key = pairKey(edge);
    const existing = groups.get(key);
    if (existing) {
      existing.edgeIds.push(edge.id);
      if (!existing.relations.includes(edge.relation)) {
        existing.relations.push(edge.relation);
      }
      existing.weight += edge.weight || 1;
      continue;
    }
    groups.set(key, {
      id: `edge:${key}`,
      source: edge.source,
      target: edge.target,
      edgeIds: [edge.id],
      relations: [edge.relation],
      weight: edge.weight || 1,
    });
  }

  return [...groups.values()];
}

export function graphTraceHash(trace: WikiGraphTrace) {
  const nodes = trace.nodes
    .map((node) => node.id)
    .sort()
    .join("|");
  const edges = trace.edges
    .map((edge) => edge.id)
    .sort()
    .join("|");
  let hash = 2166136261;
  const input = `${nodes}::${edges}`;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}
