"use client";

import {
  SigmaContainer,
  useLoadGraph,
  useRegisterEvents,
} from "@react-sigma/core";
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  NetworkIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import {
  Artifact,
  ArtifactAction,
  ArtifactActions,
  ArtifactContent,
  ArtifactHeader,
  ArtifactTitle,
} from "@/components/ai-elements/artifact";
import { Button } from "@/components/ui/button";
import {
  type GraphTraceNodeState,
  type KnowledgeGraphTraceResult,
  type WikiGraphTrace,
  type WikiGraphTraceNode,
} from "@/core/graph-trace/types";
import {
  findGraphTraceResultForArtifact,
  getActiveGraphTraceSets,
  getRenderableGraphTraceEdges,
  graphTraceHash,
  graphTraceNodeState,
} from "@/core/graph-trace/utils";
import { cn } from "@/lib/utils";

import { useArtifacts } from "../artifacts";
import { useThread } from "../messages/context";

const layoutCache = new Map<string, Map<string, { x: number; y: number }>>();

const NODE_COLORS: Record<GraphTraceNodeState, string> = {
  default: "#8fa3b8",
  expanded: "#2dd4bf",
  candidate: "#f59e0b",
  hit: "#38bdf8",
  selected: "#22c55e",
};

const NODE_TYPE_COLORS: Record<string, string> = {
  case: "#7c3aed",
  cases: "#7c3aed",
  synthesis: "#0f766e",
  guide: "#2563eb",
  guides: "#2563eb",
  indicator: "#d97706",
  indicators: "#d97706",
  table: "#64748b",
  tables: "#64748b",
  skill: "#be185d",
  skills: "#be185d",
  demo: "#0891b2",
  demos: "#0891b2",
};

const STATUS_LABELS: Record<GraphTraceNodeState, string> = {
  default: "背景节点",
  expanded: "扩展节点",
  candidate: "候选节点",
  hit: "命中节点",
  selected: "进入上下文",
};

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  return reduced;
}

function deterministicPosition(index: number, total: number) {
  const angle = (index / Math.max(total, 1)) * Math.PI * 2;
  const radius = 12 + Math.sqrt(total) * 5;
  return {
    x: Math.cos(angle) * radius,
    y: Math.sin(angle) * radius,
  };
}

function computeLayout(trace: WikiGraphTrace) {
  const hash = graphTraceHash(trace);
  const cached = layoutCache.get(hash);
  if (cached) {
    return cached;
  }

  const graph = new Graph({ type: "undirected" });
  trace.nodes.forEach((node, index) => {
    graph.addNode(node.id, deterministicPosition(index, trace.nodes.length));
  });
  for (const edge of getRenderableGraphTraceEdges(trace)) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) {
      continue;
    }
    try {
      graph.addEdgeWithKey(edge.id, edge.source, edge.target, {
        weight: edge.weight || 1,
      });
    } catch {
      // Keep graph rendering resilient if upstream emits duplicate edge ids.
    }
  }

  if (trace.nodes.length > 1 && trace.edges.length > 0) {
    const settings = forceAtlas2.inferSettings(graph);
    forceAtlas2.assign(graph, {
      iterations: trace.nodes.length > 160 ? 55 : 90,
      settings: {
        ...settings,
        gravity: 1,
        scalingRatio: 18,
        strongGravityMode: true,
        barnesHutOptimize: trace.nodes.length > 50,
      },
    });
  }

  const positions = new Map<string, { x: number; y: number }>();
  graph.forEachNode((nodeId, attrs) => {
    positions.set(nodeId, { x: attrs.x as number, y: attrs.y as number });
  });
  layoutCache.set(hash, positions);
  return positions;
}

function nodeSize(state: GraphTraceNodeState, linkCount: number) {
  const base = Math.min(13, 4 + Math.sqrt(Math.max(linkCount, 0)) * 2);
  if (state === "selected") return base + 8;
  if (state === "hit") return base + 5;
  if (state === "candidate") return base + 4;
  if (state === "expanded") return base + 3;
  return Math.max(4.2, base * 0.72);
}

function nodeColor(node: WikiGraphTraceNode, state: GraphTraceNodeState) {
  if (state !== "default") {
    return NODE_COLORS[state];
  }
  return NODE_TYPE_COLORS[node.type] ?? NODE_COLORS.default;
}

function buildSigmaGraph(trace: WikiGraphTrace, activeTimelineIndex: number) {
  const positions = computeLayout(trace);
  const graph = new Graph({ type: "undirected" });
  const activeSets = getActiveGraphTraceSets(trace, activeTimelineIndex);

  for (const node of trace.nodes) {
    const state = graphTraceNodeState({
      nodeId: node.id,
      trace,
      activeTimelineIndex,
    });
    const position = positions.get(node.id) ?? { x: 0, y: 0 };
    graph.addNode(node.id, {
      x: position.x,
      y: position.y,
      size: nodeSize(state, node.link_count),
      color: nodeColor(node, state),
      label: nodeDisplayTitle(node),
      nodePath: node.path,
      nodeType: node.type,
      state,
    });
  }

  for (const edge of getRenderableGraphTraceEdges(trace)) {
    if (!graph.hasNode(edge.source) || !graph.hasNode(edge.target)) {
      continue;
    }
    const selectedEdge =
      activeSets.selectedNodes.has(edge.source) ||
      activeSets.selectedNodes.has(edge.target);
    const expandedEdge = edge.edgeIds.some((edgeId) =>
      activeSets.expandedEdges.has(edgeId),
    );
    const activeEdge = expandedEdge || selectedEdge;
    try {
      graph.addEdgeWithKey(edge.id, edge.source, edge.target, {
        color: selectedEdge
          ? "rgba(34,197,94,0.92)"
          : expandedEdge
            ? "rgba(56,189,248,0.82)"
            : "rgba(100,116,139,0.28)",
        size: activeEdge ? 2.4 : Math.min(1.1, 0.45 + edge.weight * 0.08),
      });
    } catch {
      // Ignore duplicate edge ids from malformed trace payloads.
    }
  }

  return graph;
}

function SigmaGraph({
  trace,
  activeTimelineIndex,
  onSelectNode,
}: {
  trace: WikiGraphTrace;
  activeTimelineIndex: number;
  onSelectNode: (nodeId: string) => void;
}) {
  const graph = useMemo(
    () => buildSigmaGraph(trace, activeTimelineIndex),
    [activeTimelineIndex, trace],
  );

  return (
    <SigmaContainer
      className="size-full"
      settings={{
        defaultNodeType: "circle",
        renderEdgeLabels: false,
        hideEdgesOnMove: true,
        hideLabelsOnMove: true,
        labelSize: 12,
        labelRenderedSizeThreshold: 0,
        labelWeight: "600",
        labelColor: { color: "#e2e8f0" },
        defaultEdgeColor: "rgba(100,116,139,0.28)",
        defaultNodeColor: NODE_COLORS.default,
        stagePadding: 24,
      }}
      style={{ width: "100%", height: "100%", background: "transparent" }}
    >
      <GraphLoader graph={graph} />
      <GraphEvents onSelectNode={onSelectNode} />
    </SigmaContainer>
  );
}

function GraphLoader({ graph }: { graph: Graph }) {
  const loadGraph = useLoadGraph();
  useEffect(() => {
    loadGraph(graph);
  }, [graph, loadGraph]);
  return null;
}

function GraphEvents({
  onSelectNode,
}: {
  onSelectNode: (nodeId: string) => void;
}) {
  const registerEvents = useRegisterEvents();
  useEffect(() => {
    registerEvents({
      clickNode: ({ node }) => onSelectNode(node),
    });
  }, [onSelectNode, registerEvents]);
  return null;
}

function GraphTraceFallback({
  result,
}: {
  result: KnowledgeGraphTraceResult | null;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <NetworkIcon className="text-muted-foreground size-10" />
      <div className="text-sm font-medium">暂无可展示的知识图谱追踪</div>
      <div className="text-muted-foreground max-w-sm text-xs leading-5">
        {result?.results?.length
          ? "本次知识检索有结果，但没有返回图谱结构。仍可在聊天步骤中查看普通检索结果。"
          : "本次工具结果里没有可解析的 graph_trace。"}
      </div>
    </div>
  );
}

function LegendItem({ state }: { state: GraphTraceNodeState }) {
  return (
    <div className="flex items-center gap-2 text-xs">
      <span
        className="size-2.5 rounded-full"
        style={{ backgroundColor: NODE_COLORS[state] }}
      />
      <span className="text-muted-foreground">{STATUS_LABELS[state]}</span>
    </div>
  );
}

function nodeById(trace: WikiGraphTrace, nodeId: string | null) {
  if (!nodeId) return undefined;
  return trace.nodes.find((node) => node.id === nodeId);
}

function normalizePath(path: string | undefined) {
  return path?.replace(/^\/+/, "").replace(/^wiki\//, "") ?? "";
}

function resultForNode(
  result: KnowledgeGraphTraceResult | null,
  node: WikiGraphTraceNode,
) {
  const nodePath = normalizePath(node.path);
  return result?.results?.find((item) => {
    const itemPath = normalizePath(item.path);
    return itemPath === nodePath || item.title === node.title;
  });
}

function formatScore(score: unknown) {
  if (typeof score !== "number" || !Number.isFinite(score)) {
    return "未返回";
  }
  if (score >= 0 && score <= 1) {
    return `${Math.round(score * 100)}%`;
  }
  return Number.isInteger(score) ? String(score) : score.toFixed(2);
}

function nodeDisplayTitle(node: WikiGraphTraceNode) {
  return node.title || node.path || node.id;
}

function scoreForNode(
  trace: WikiGraphTrace,
  result: KnowledgeGraphTraceResult | null,
  node: WikiGraphTraceNode,
) {
  return (
    resultForNode(result, node)?.score ?? trace.candidate_scores?.[node.id]
  );
}

function scopeFromPath(path: string | undefined) {
  return path
    ?.split("/")
    .find((part) =>
      ["cases", "guides", "indicators", "tables", "skills", "demos"].includes(
        part,
      ),
    );
}

function nodeTitles(trace: WikiGraphTrace, nodeIds: string[]) {
  return nodeIds
    .map((nodeId) => nodeById(trace, nodeId)?.title ?? nodeId)
    .slice(0, 6);
}

function TimelineStepDetail({
  trace,
  result,
  activeTimelineIndex,
}: {
  trace: WikiGraphTrace;
  result: KnowledgeGraphTraceResult | null;
  activeTimelineIndex: number;
}) {
  const step = trace.timeline[activeTimelineIndex];
  if (!step) {
    return null;
  }
  const titles = nodeTitles(trace, step.node_ids);
  return (
    <div className="bg-muted/30 mt-2 rounded-md px-3 py-2 text-[11px] leading-5">
      {step.phase === "query" && (
        <div>
          <span className="text-muted-foreground">查询：</span>
          {step.query ?? result?.query ?? "本次用户问题"}
        </div>
      )}
      {step.phase === "hit" && (
        <div>
          <span className="text-muted-foreground">命中：</span>
          {titles.length ? titles.join("、") : "暂无命中节点"}
        </div>
      )}
      {step.phase === "expand" && (
        <div>
          <span className="text-muted-foreground">扩展：</span>沿{" "}
          {step.edge_ids.length} 条关系扩展到{" "}
          {titles.length ? titles.join("、") : "相关节点"}
        </div>
      )}
      {step.phase === "candidate" && (
        <div>
          <span className="text-muted-foreground">候选：</span>
          {titles.length ? titles.join("、") : "本次没有形成候选节点"}
        </div>
      )}
      {step.phase === "no_match" && (
        <div>
          <span className="text-muted-foreground">未映射：</span>
          检索返回了结果，但没有匹配到当前知识图谱里的节点。
        </div>
      )}
      {(step.phase === "select" || step.phase === "context") && (
        <div>
          <span className="text-muted-foreground">进入上下文：</span>
          将候选知识节点传给 Agent 作为回答参考；最终业务结论由 Agent
          按需求分析流程判断，不在图谱里伪造裁决理由。
        </div>
      )}
      {![
        "query",
        "hit",
        "expand",
        "candidate",
        "no_match",
        "select",
        "context",
      ].includes(step.phase) && <div>{step.title}</div>}
    </div>
  );
}

function EvidenceList({
  trace,
  result,
  onSelectNode,
}: {
  trace: WikiGraphTrace;
  result: KnowledgeGraphTraceResult | null;
  onSelectNode: (nodeId: string) => void;
}) {
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(
    trace.selected_evidence_node_ids[0] ?? null,
  );
  const nodes = trace.selected_evidence_node_ids
    .map((nodeId) => nodeById(trace, nodeId))
    .filter((node): node is WikiGraphTraceNode => Boolean(node));
  if (nodes.length === 0) {
    return (
      <div className="text-muted-foreground rounded-md border px-3 py-2 text-xs">
        暂无进入上下文的节点
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      {nodes.map((node, index) => {
        const item = resultForNode(result, node);
        const score = item?.score ?? trace.candidate_scores?.[node.id];
        const expanded = expandedNodeId === node.id;
        const preview = item?.content_preview ?? item?.content ?? item?.snippet;
        const scope = scopeFromPath(item?.path ?? node.path);
        return (
          <div key={node.id} className="rounded-md border">
            <button
              className="hover:bg-muted/60 flex w-full cursor-pointer items-start gap-2 px-3 py-2 text-left transition-colors"
              type="button"
              onClick={() => {
                onSelectNode(node.id);
                setExpandedNodeId(expanded ? null : node.id);
              }}
            >
              <span className="bg-primary text-primary-foreground mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full font-mono text-[10px]">
                {index + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium">
                  {nodeDisplayTitle(node)}
                </span>
                <span className="text-muted-foreground mt-1 block truncate text-[11px]">
                  相关度 {formatScore(score)}
                  {scope ? ` · ${scope}` : ""} · {node.path}
                </span>
              </span>
              {expanded ? (
                <ChevronDownIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              ) : (
                <ChevronRightIcon className="text-muted-foreground mt-0.5 size-4 shrink-0" />
              )}
            </button>
            {expanded && (
              <div className="border-t px-3 py-2 text-[11px] leading-5">
                <div className="text-muted-foreground mb-1">召回信息</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                  <div>检索相关度：{formatScore(score)}</div>
                  <div>来源：{item?.source ?? result?.provider ?? "未知"}</div>
                  <div>层级：{scope ?? "未知"}</div>
                  <div>状态：进入回答上下文</div>
                </div>
                {preview && (
                  <>
                    <div className="text-muted-foreground mt-2 mb-1">
                      内容摘要
                    </div>
                    <div className="bg-muted/30 max-h-36 overflow-auto rounded px-2 py-1.5">
                      {preview}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function CandidateList({
  trace,
  result,
  onSelectNode,
}: {
  trace: WikiGraphTrace;
  result: KnowledgeGraphTraceResult | null;
  onSelectNode: (nodeId: string) => void;
}) {
  const nodes = trace.candidate_node_ids
    .map((nodeId) => nodeById(trace, nodeId))
    .filter((node): node is WikiGraphTraceNode => Boolean(node));
  if (nodes.length === 0) {
    return (
      <div className="text-muted-foreground rounded-md border px-3 py-2 text-xs">
        本次没有候选节点
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {nodes.map((node, index) => {
        const item = resultForNode(result, node);
        const scope = scopeFromPath(item?.path ?? node.path);
        const score = item?.score ?? trace.candidate_scores?.[node.id];
        return (
          <button
            key={node.id}
            className="hover:bg-muted/60 flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left transition-colors"
            type="button"
            onClick={() => onSelectNode(node.id)}
          >
            <span className="text-muted-foreground w-5 shrink-0 font-mono text-[10px]">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-medium">
                {nodeDisplayTitle(node)}
              </span>
              <span className="text-muted-foreground mt-0.5 block truncate text-[11px]">
                {scope ?? node.type} ·{" "}
                {item?.source ?? result?.provider ?? "知识库"}
              </span>
            </span>
            <span className="bg-muted text-muted-foreground shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px]">
              {formatScore(score)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function GraphTracePanel({
  className,
  artifact,
}: {
  className?: string;
  artifact: string;
}) {
  const { thread } = useThread();
  const { setOpen } = useArtifacts();
  const reducedMotion = usePrefersReducedMotion();
  const result = useMemo(
    () =>
      findGraphTraceResultForArtifact({ artifact, messages: thread.messages }),
    [artifact, thread.messages],
  );
  const trace = result?.graph_trace;
  const maxTimelineIndex = Math.max((trace?.timeline.length ?? 1) - 1, 0);
  const renderableEdgeCount = useMemo(
    () => (trace ? getRenderableGraphTraceEdges(trace).length : 0),
    [trace],
  );
  const [activeTimelineIndex, setActiveTimelineIndex] = useState(0);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);

  useEffect(() => {
    setSelectedNodeId(null);
    setActiveTimelineIndex(reducedMotion ? maxTimelineIndex : 0);
    setAutoPlay(!reducedMotion);
  }, [artifact, maxTimelineIndex, reducedMotion]);

  useEffect(() => {
    if (!trace || reducedMotion || !autoPlay) {
      return;
    }
    if (activeTimelineIndex >= maxTimelineIndex) {
      setAutoPlay(false);
      return;
    }
    const timeout = window.setTimeout(() => {
      setActiveTimelineIndex((current) =>
        Math.min(current + 1, maxTimelineIndex),
      );
    }, 800);
    return () => window.clearTimeout(timeout);
  }, [activeTimelineIndex, autoPlay, maxTimelineIndex, reducedMotion, trace]);

  function selectTimelineStep(index: number) {
    setAutoPlay(false);
    setActiveTimelineIndex(index);
    const nodeId = trace?.timeline[index]?.node_ids[0];
    if (nodeId) {
      setSelectedNodeId(nodeId);
    } else {
      setSelectedNodeId(null);
    }
  }

  const selectedNode = trace ? nodeById(trace, selectedNodeId) : undefined;
  const selectedNodeResult =
    trace && selectedNode ? resultForNode(result, selectedNode) : undefined;
  const selectedNodeScore =
    trace && selectedNode
      ? scoreForNode(trace, result, selectedNode)
      : undefined;
  const selectedNodePreview =
    selectedNodeResult?.content_preview ??
    selectedNodeResult?.content ??
    selectedNodeResult?.snippet;
  const selectedNodeScope = scopeFromPath(
    selectedNodeResult?.path ?? selectedNode?.path,
  );
  const showSelectedNodeRecall =
    selectedNodeResult !== undefined ? true : selectedNodeScore !== undefined;

  return (
    <Artifact className={cn("size-full", className)}>
      <ArtifactHeader className="px-3">
        <div className="flex min-w-0 items-center gap-2">
          <NetworkIcon className="text-primary size-4 shrink-0" />
          <ArtifactTitle className="truncate">Wiki Graph Trace</ArtifactTitle>
        </div>
        <ArtifactActions>
          {trace && (
            <ArtifactAction
              icon={RotateCcwIcon}
              label="Replay"
              tooltip="Replay trace"
              onClick={() => {
                setSelectedNodeId(null);
                setActiveTimelineIndex(0);
                setAutoPlay(!reducedMotion);
              }}
            />
          )}
          <ArtifactAction
            icon={XIcon}
            label="Close"
            tooltip="Close"
            onClick={() => setOpen(false)}
          />
        </ArtifactActions>
      </ArtifactHeader>
      <ArtifactContent className="flex flex-col gap-3 p-3">
        {!trace || trace.nodes.length === 0 ? (
          <GraphTraceFallback result={result} />
        ) : (
          <>
            <section className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-md border px-3 py-2">
                <div className="text-muted-foreground">节点</div>
                <div className="font-mono text-base">{trace.nodes.length}</div>
              </div>
              <div className="rounded-md border px-3 py-2">
                <div className="text-muted-foreground">关系</div>
                <div className="font-mono text-base">{trace.edges.length}</div>
                {renderableEdgeCount !== trace.edges.length && (
                  <div className="text-muted-foreground truncate text-[10px]">
                    折叠为 {renderableEdgeCount} 条线
                  </div>
                )}
              </div>
              <div className="rounded-md border px-3 py-2">
                <div className="text-muted-foreground">上下文</div>
                <div className="font-mono text-base">
                  {trace.selected_evidence_node_ids.length}
                </div>
              </div>
            </section>

            <section className="bg-muted/20 min-h-[360px] overflow-hidden rounded-md border">
              <SigmaGraph
                trace={trace}
                activeTimelineIndex={activeTimelineIndex}
                onSelectNode={setSelectedNodeId}
              />
            </section>

            <section className="grid grid-cols-2 gap-x-3 gap-y-2">
              <LegendItem state="default" />
              <LegendItem state="hit" />
              <LegendItem state="expanded" />
              <LegendItem state="candidate" />
              <LegendItem state="selected" />
            </section>

            <section className="rounded-md border p-3">
              <div className="mb-2 text-xs font-medium">检索阶段</div>
              <div className="flex flex-col gap-1">
                {trace.timeline.map((step, index) => (
                  <Button
                    key={`${step.phase}-${index}`}
                    className="h-auto justify-start px-2 py-1.5 text-left text-xs"
                    variant={
                      index === activeTimelineIndex ? "secondary" : "ghost"
                    }
                    onClick={() => selectTimelineStep(index)}
                  >
                    <span className="font-mono text-[10px] opacity-60">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="ml-2 truncate">{step.title}</span>
                  </Button>
                ))}
              </div>
              <TimelineStepDetail
                activeTimelineIndex={activeTimelineIndex}
                result={result}
                trace={trace}
              />
            </section>

            {selectedNode && (
              <section className="rounded-md border p-3">
                <div className="mb-1 text-xs font-medium">
                  {nodeDisplayTitle(selectedNode)}
                </div>
                <div className="text-muted-foreground text-[11px] leading-5">
                  <div>路径：{selectedNode.path}</div>
                  <div>类型：{selectedNode.type}</div>
                  <div>
                    状态：
                    {
                      STATUS_LABELS[
                        graphTraceNodeState({
                          nodeId: selectedNode.id,
                          trace,
                          activeTimelineIndex,
                        })
                      ]
                    }
                  </div>
                </div>
                {showSelectedNodeRecall && (
                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] leading-5">
                    <div>检索相关度：{formatScore(selectedNodeScore)}</div>
                    <div>
                      来源：
                      {selectedNodeResult?.source ??
                        result?.provider ??
                        "知识库"}
                    </div>
                    <div>层级：{selectedNodeScope ?? "未知"}</div>
                    <div>
                      {trace.selected_evidence_node_ids.includes(
                        selectedNode.id,
                      )
                        ? "状态：进入回答上下文"
                        : "状态：图谱节点"}
                    </div>
                  </div>
                )}
                {selectedNodePreview && (
                  <div className="bg-muted/30 mt-2 max-h-28 overflow-auto rounded px-2 py-1.5 text-[11px] leading-5">
                    {selectedNodePreview}
                  </div>
                )}
              </section>
            )}

            <section>
              <div className="mb-2 text-xs font-medium">候选节点相关度</div>
              <CandidateList
                result={result}
                trace={trace}
                onSelectNode={setSelectedNodeId}
              />
            </section>

            <section>
              <div className="mb-2 text-xs font-medium">
                进入回答上下文的节点
              </div>
              <EvidenceList
                result={result}
                trace={trace}
                onSelectNode={setSelectedNodeId}
              />
            </section>
          </>
        )}
      </ArtifactContent>
    </Artifact>
  );
}
