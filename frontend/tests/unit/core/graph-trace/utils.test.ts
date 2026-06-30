import { describe, expect, test } from "vitest";

import type { WikiGraphTrace } from "@/core/graph-trace/types";
import {
  buildGraphTraceArtifactUrl,
  extractGraphTraceArtifacts,
  findGraphTraceResultForArtifact,
  getActiveGraphTraceSets,
  getRenderableGraphTraceEdges,
  graphTraceNodeState,
  isKnowledgeGraphTraceResult,
  parseKnowledgeGraphTraceResult,
  parseGraphTraceArtifact,
} from "@/core/graph-trace/utils";

const trace: WikiGraphTrace = {
  nodes: [
    {
      id: "case",
      title: "Case",
      path: "wiki/cases/case.md",
      type: "case",
      link_count: 1,
    },
    {
      id: "indicator",
      title: "Indicator",
      path: "wiki/indicators/indicator.md",
      type: "indicator",
      link_count: 1,
    },
  ],
  edges: [
    {
      id: "case->indicator:wikilink",
      source: "case",
      target: "indicator",
      weight: 1,
      relation: "wikilink",
    },
  ],
  hit_node_ids: ["case"],
  expanded_node_ids: ["indicator"],
  expanded_edge_ids: ["case->indicator:wikilink"],
  candidate_node_ids: ["case"],
  selected_evidence_node_ids: ["case"],
  timeline: [
    { phase: "query", title: "Query", node_ids: [], edge_ids: [] },
    { phase: "hit", title: "Hit", node_ids: ["case"], edge_ids: [] },
    {
      phase: "expand",
      title: "Expand",
      node_ids: ["indicator"],
      edge_ids: ["case->indicator:wikilink"],
    },
    { phase: "select", title: "Select", node_ids: ["case"], edge_ids: [] },
  ],
};

describe("graph trace artifact helpers", () => {
  test("round-trips graph trace artifact ids", () => {
    const artifact = buildGraphTraceArtifactUrl({
      toolCallId: "call/1",
      messageId: "message-1",
    });

    expect(artifact).toBe("graph-trace:call%2F1?message_id=message-1");
    expect(parseGraphTraceArtifact(artifact)).toEqual({
      toolCallId: "call/1",
      messageId: "message-1",
    });
  });

  test("recognizes knowledge lookup graph trace results", () => {
    expect(
      isKnowledgeGraphTraceResult({
        capability_type: "knowledge_lookup",
        graph_trace: trace,
      }),
    ).toBe(true);
    expect(
      isKnowledgeGraphTraceResult({ capability_type: "knowledge_lookup" }),
    ).toBe(false);
  });

  test("finds graph trace result from a selected tool artifact", () => {
    const artifact = buildGraphTraceArtifactUrl({ toolCallId: "call-1" });
    const result = findGraphTraceResultForArtifact({
      artifact,
      messages: [
        {
          type: "tool",
          tool_call_id: "call-1",
          content: JSON.stringify({
            capability_type: "knowledge_lookup",
            graph_trace: trace,
          }),
        },
      ] as never,
    });

    expect(result?.graph_trace.nodes).toHaveLength(2);
  });

  test("extracts graph trace artifacts from thread messages", () => {
    const items = extractGraphTraceArtifacts([
      {
        id: "ai-1",
        type: "ai",
        content: "",
        tool_calls: [
          {
            id: "call-1",
            name: "bash",
            args: {},
          },
        ],
      },
      {
        type: "tool",
        tool_call_id: "call-1",
        content: JSON.stringify({
          capability_type: "knowledge_lookup",
          query: "holiday flow",
          graph_trace: trace,
        }),
      },
    ] as never);

    expect(items).toHaveLength(1);
    expect(items[0]?.artifact).toBe("graph-trace:call-1?message_id=ai-1");
    expect(items[0]?.subtitle).toBe("holiday flow");
  });

  test("derives active node and edge sets by timeline phase", () => {
    expect(getActiveGraphTraceSets(trace, 1).hitNodes.has("case")).toBe(true);
    expect(getActiveGraphTraceSets(trace, 1).expandedNodes.size).toBe(0);
    expect(
      getActiveGraphTraceSets(trace, 2).expandedEdges.has(
        "case->indicator:wikilink",
      ),
    ).toBe(true);
    expect(
      graphTraceNodeState({ nodeId: "case", trace, activeTimelineIndex: 3 }),
    ).toBe("selected");
    expect(
      graphTraceNodeState({
        nodeId: "indicator",
        trace,
        activeTimelineIndex: 3,
      }),
    ).toBe("expanded");
  });

  test("normalizes old graph trace payloads with missing optional arrays", () => {
    const result = parseKnowledgeGraphTraceResult({
      capability_type: "knowledge_lookup",
      graph_trace: {
        nodes: [
          {
            id: "case",
            path: "wiki/cases/case.md",
          },
        ],
        edges: [],
      },
    });

    expect(result?.graph_trace.nodes[0]?.title).toBe("wiki/cases/case.md");
    expect(result?.graph_trace.hit_node_ids).toEqual([]);
    expect(result?.graph_trace.timeline[0]?.phase).toBe("query");
  });

  test("uses timeline phases rather than fixed indexes for active sets", () => {
    const reorderedTrace: WikiGraphTrace = {
      ...trace,
      timeline: [
        { phase: "query", title: "Query", node_ids: [], edge_ids: [] },
        {
          phase: "expand",
          title: "Expand early",
          node_ids: ["indicator"],
          edge_ids: ["case->indicator:wikilink"],
        },
        { phase: "hit", title: "Hit late", node_ids: ["case"], edge_ids: [] },
      ],
    };

    const afterExpand = getActiveGraphTraceSets(reorderedTrace, 1);
    expect(afterExpand.expandedNodes.has("indicator")).toBe(true);
    expect(afterExpand.hitNodes.size).toBe(0);

    const afterHit = getActiveGraphTraceSets(reorderedTrace, 2);
    expect(afterHit.hitNodes.has("case")).toBe(true);
  });

  test("supports real trace candidate and context phases", () => {
    const eventTrace: WikiGraphTrace = {
      ...trace,
      timeline: [
        { phase: "query", title: "Query", node_ids: [], edge_ids: [] },
        { phase: "hit", title: "Hit", node_ids: ["case"], edge_ids: [] },
        {
          phase: "candidate",
          title: "Candidate",
          node_ids: ["case"],
          edge_ids: [],
        },
        {
          phase: "context",
          title: "Context",
          node_ids: ["case"],
          edge_ids: ["case->indicator:wikilink"],
        },
      ],
    };

    expect(
      getActiveGraphTraceSets(eventTrace, 2).candidateNodes.has("case"),
    ).toBe(true);
    expect(
      graphTraceNodeState({
        nodeId: "case",
        trace: eventTrace,
        activeTimelineIndex: 3,
      }),
    ).toBe("selected");
  });

  test("collapses parallel trace edges for simple graph rendering", () => {
    const renderableEdges = getRenderableGraphTraceEdges({
      ...trace,
      edges: [
        {
          id: "case->indicator:wikilink",
          source: "case",
          target: "indicator",
          weight: 1,
          relation: "wikilink",
        },
        {
          id: "indicator->case:ref",
          source: "indicator",
          target: "case",
          weight: 2,
          relation: "ref",
        },
      ],
    });

    expect(renderableEdges).toHaveLength(1);
    expect(renderableEdges[0]?.source).toBe("case");
    expect(renderableEdges[0]?.target).toBe("indicator");
    expect(renderableEdges[0]?.edgeIds.sort()).toEqual([
      "case->indicator:wikilink",
      "indicator->case:ref",
    ]);
    expect(renderableEdges[0]?.relations.sort()).toEqual(["ref", "wikilink"]);
    expect(renderableEdges[0]?.weight).toBe(3);
  });
});
