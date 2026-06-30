export interface WikiGraphTraceNode {
  id: string;
  title: string;
  path: string;
  type: string;
  link_count: number;
}

export interface WikiGraphTraceEdge {
  id: string;
  source: string;
  target: string;
  weight: number;
  relation: string;
}

export interface WikiGraphTraceTimelineStep {
  phase: "query" | "hit" | "expand" | "select" | string;
  title: string;
  query?: string;
  node_ids: string[];
  edge_ids: string[];
}

export interface WikiGraphTrace {
  nodes: WikiGraphTraceNode[];
  edges: WikiGraphTraceEdge[];
  hit_node_ids: string[];
  expanded_node_ids: string[];
  expanded_edge_ids: string[];
  candidate_node_ids: string[];
  candidate_scores?: Record<string, number>;
  selected_evidence_node_ids: string[];
  timeline: WikiGraphTraceTimelineStep[];
}

export interface KnowledgeGraphTraceResult {
  capability_type: "knowledge_lookup";
  provider?: string;
  query?: string;
  source?: string;
  note?: string;
  results?: Array<{
    path?: string;
    title?: string;
    score?: number;
    snippet?: string;
    content?: string;
    content_preview?: string;
    source?: string;
  }>;
  graph_trace: WikiGraphTrace;
}

export type GraphTraceNodeState =
  | "default"
  | "expanded"
  | "candidate"
  | "hit"
  | "selected";
