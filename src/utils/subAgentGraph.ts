import { Task } from '../types/agent';

export type SubAgentRoleKind =
  | 'researcher'
  | 'quant'
  | 'macro'
  | 'architect'
  | 'auditor'
  | 'gate'
  | 'strategist'
  | 'synthesizer';

export interface SubAgentRoleMeta {
  kind: SubAgentRoleKind;
  label: string;
  engineLabel: string;
}

export interface SubAgentGraphNode {
  task: Task;
  stepNumber: number;
  waveIndex: number;
  laneIndex: number;
  x: number;
  y: number;
  width: number;
  height: number;
  role: SubAgentRoleMeta;
  isCriticalPath: boolean;
  upstreamIds: string[];
  downstreamIds: string[];
}

export interface SubAgentGraphEdge {
  id: string;
  fromId: string;
  toId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
  isCritical: boolean;
  state: 'active' | 'done' | 'blocked' | 'idle';
}

export interface SubAgentGraphWave {
  waveIndex: number;
  x: number;
  width: number;
  nodeCount: number;
  isParallel: boolean;
  hasActiveNode: boolean;
}

export interface SubAgentGraphLayout {
  nodes: SubAgentGraphNode[];
  edges: SubAgentGraphEdge[];
  waves: SubAgentGraphWave[];
  canvasWidth: number;
  canvasHeight: number;
  criticalCount: number;
  activeCount: number;
  completedCount: number;
}

export const GRAPH_NODE_WIDTH = 248;
export const GRAPH_NODE_HEIGHT = 124;
export const GRAPH_COL_GAP = 72;
export const GRAPH_ROW_GAP = 20;
export const GRAPH_PAD_X = 24;
export const GRAPH_PAD_TOP = 54;
export const GRAPH_PAD_BOTTOM = 24;

export function inferSubAgentRole(task: Task): SubAgentRoleMeta {
  const tool = String(task.tool || '').toLowerCase();
  const expected = String(task.expectedArtifact || '').toLowerCase();

  if (task.subAgentRole && task.subAgentRole.trim()) {
    return {
      kind: 'synthesizer',
      label: task.subAgentRole.trim(),
      engineLabel: task.modelUsed || task.fastModelHint || task.tool,
    };
  }

  if (tool === 'web_search') {
    return {
      kind: 'researcher',
      label: 'Web Researcher',
      engineLabel: 'Tavily · Search Grounding',
    };
  }

  if (tool === 'calculator') {
    return {
      kind: 'quant',
      label: 'Quantitative Modeler',
      engineLabel: 'Deterministic Math Engine',
    };
  }

  if (tool === 'exchange_rates' || tool === 'country_data') {
    return {
      kind: 'macro',
      label: 'Macro Data Analyst',
      engineLabel: tool === 'exchange_rates' ? 'Live FX API' : 'World Bank API',
    };
  }

  if (tool === 'artifact_validator' || tool === 'verification_harness') {
    return {
      kind: 'auditor',
      label: 'Verification Auditor',
      engineLabel: tool === 'artifact_validator' ? 'Structural & XSS Audit' : 'Verification Harness',
    };
  }

  if (tool === 'site_publisher' || task.requiresApproval) {
    return {
      kind: 'gate',
      label: 'Release Coordinator',
      engineLabel: 'Human Approval Gate',
    };
  }

  if (tool === 'llm_reasoning' && expected.endsWith('.html')) {
    return {
      kind: 'architect',
      label: 'Interface Architect',
      engineLabel: task.modelUsed || task.fastModelHint || 'gemini-3.5-flash-lite',
    };
  }

  if (
    task.stage === 'UNDERSTAND' ||
    task.stage === 'STRATEGISE' ||
    task.stage === 'VERIFY_RECOVER'
  ) {
    return {
      kind: 'strategist',
      label: 'Lead Strategist',
      engineLabel: task.modelUsed || task.fastModelHint || 'gemini-3.5-flash-lite',
    };
  }

  return {
    kind: 'synthesizer',
    label: 'Deliverable Synthesizer',
    engineLabel: task.modelUsed || task.fastModelHint || (task.simulated ? 'Sandbox' : task.tool),
  };
}

function computeTopologicalWaves(tasks: Task[]): Map<string, number> {
  const byId = new Map<string, Task>(tasks.map((t) => [t.id, t]));
  const memo = new Map<string, number>();
  const visiting = new Set<string>();

  const getDepth = (id: string): number => {
    if (memo.has(id)) return memo.get(id)!;
    if (visiting.has(id)) return 0; // Guard against cycles
    visiting.add(id);

    const task = byId.get(id);
    const deps = (task?.dependencies || []).filter((d) => byId.has(d));
    let depth = 0;
    for (const depId of deps) {
      depth = Math.max(depth, getDepth(depId) + 1);
    }

    visiting.delete(id);
    memo.set(id, depth);
    return depth;
  };

  for (const t of tasks) {
    getDepth(t.id);
  }
  return memo;
}

export function buildSubAgentGraphLayout(
  tasks: Task[],
  criticalPathIds?: string[]
): SubAgentGraphLayout {
  if (!tasks || tasks.length === 0) {
    return {
      nodes: [],
      edges: [],
      waves: [],
      canvasWidth: 640,
      canvasHeight: 220,
      criticalCount: 0,
      activeCount: 0,
      completedCount: 0,
    };
  }

  const criticalSet = new Set<string>(criticalPathIds || []);
  const topoWaves = computeTopologicalWaves(tasks);
  const allHaveWaveIndex = tasks.every((t) => typeof t.waveIndex === 'number' && t.waveIndex >= 0);

  const downstreamMap = new Map<string, string[]>();
  const taskIdSet = new Set(tasks.map((t) => t.id));
  for (const t of tasks) {
    downstreamMap.set(t.id, []);
  }
  for (const t of tasks) {
    for (const depId of t.dependencies || []) {
      if (taskIdSet.has(depId)) {
        downstreamMap.get(depId)!.push(t.id);
      }
    }
  }

  const waveBuckets = new Map<number, Array<{ task: Task; stepNumber: number }>>();
  tasks.forEach((task, idx) => {
    const rawWave = allHaveWaveIndex ? Number(task.waveIndex) : topoWaves.get(task.id) ?? 0;
    const w = Number.isFinite(rawWave) && rawWave >= 0 ? rawWave : 0;
    if (!waveBuckets.has(w)) {
      waveBuckets.set(w, []);
    }
    waveBuckets.get(w)!.push({ task, stepNumber: idx + 1 });
  });

  const sortedWaveKeys = Array.from(waveBuckets.keys()).sort((a, b) => a - b);
  const maxLanes = Math.max(
    1,
    ...sortedWaveKeys.map((wk) => waveBuckets.get(wk)?.length || 1)
  );

  const totalColumns = Math.max(1, sortedWaveKeys.length);
  const contentHeight =
    maxLanes * GRAPH_NODE_HEIGHT + Math.max(0, maxLanes - 1) * GRAPH_ROW_GAP;
  const canvasWidth =
    GRAPH_PAD_X * 2 +
    totalColumns * GRAPH_NODE_WIDTH +
    Math.max(0, totalColumns - 1) * GRAPH_COL_GAP;
  const canvasHeight = GRAPH_PAD_TOP + contentHeight + GRAPH_PAD_BOTTOM;

  const nodes: SubAgentGraphNode[] = [];
  const nodeById = new Map<string, SubAgentGraphNode>();
  const waves: SubAgentGraphWave[] = [];

  sortedWaveKeys.forEach((waveKey, colIdx) => {
    const bucket = waveBuckets.get(waveKey) || [];
    const colHeight =
      bucket.length * GRAPH_NODE_HEIGHT + Math.max(0, bucket.length - 1) * GRAPH_ROW_GAP;
    const startY = GRAPH_PAD_TOP + Math.round((contentHeight - colHeight) / 2);
    const colX = GRAPH_PAD_X + colIdx * (GRAPH_NODE_WIDTH + GRAPH_COL_GAP);

    let hasActiveNode = false;
    bucket.forEach(({ task, stepNumber }, laneIdx) => {
      const y = startY + laneIdx * (GRAPH_NODE_HEIGHT + GRAPH_ROW_GAP);
      const isCrit = Boolean(task.isCriticalPath || criticalSet.has(task.id));
      if (task.status === 'running' || task.status === 'retrying') {
        hasActiveNode = true;
      }
      const node: SubAgentGraphNode = {
        task,
        stepNumber,
        waveIndex: colIdx,
        laneIndex: laneIdx,
        x: colX,
        y,
        width: GRAPH_NODE_WIDTH,
        height: GRAPH_NODE_HEIGHT,
        role: inferSubAgentRole(task),
        isCriticalPath: isCrit,
        upstreamIds: (task.dependencies || []).filter((d) => taskIdSet.has(d)),
        downstreamIds: downstreamMap.get(task.id) || [],
      };
      nodes.push(node);
      nodeById.set(task.id, node);
    });

    waves.push({
      waveIndex: colIdx,
      x: colX,
      width: GRAPH_NODE_WIDTH,
      nodeCount: bucket.length,
      isParallel: bucket.length >= 2,
      hasActiveNode,
    });
  });

  const edges: SubAgentGraphEdge[] = [];
  for (const targetNode of nodes) {
    for (const depId of targetNode.upstreamIds) {
      const sourceNode = nodeById.get(depId);
      if (!sourceNode) continue;

      const x1 = sourceNode.x + sourceNode.width;
      const y1 = sourceNode.y + sourceNode.height / 2;
      const x2 = targetNode.x;
      const y2 = targetNode.y + targetNode.height / 2;
      const dx = Math.max(36, Math.abs(x2 - x1) * 0.5);

      const srcStatus = sourceNode.task.status;
      const dstStatus = targetNode.task.status;

      let state: SubAgentGraphEdge['state'] = 'idle';
      if (srcStatus === 'failed' || srcStatus === 'awaiting_approval') {
        state = 'blocked';
      } else if (
        srcStatus === 'completed' &&
        (dstStatus === 'running' || dstStatus === 'retrying')
      ) {
        state = 'active';
      } else if (
        srcStatus === 'completed' &&
        (dstStatus === 'completed' || dstStatus === 'simulated')
      ) {
        state = 'done';
      } else if (srcStatus === 'running' || srcStatus === 'retrying') {
        state = 'idle';
      }

      edges.push({
        id: `edge-${sourceNode.task.id}->${targetNode.task.id}`,
        fromId: sourceNode.task.id,
        toId: targetNode.task.id,
        x1,
        y1,
        x2,
        y2,
        cx1: x1 + dx,
        cy1: y1,
        cx2: x2 - dx,
        cy2: y2,
        isCritical: sourceNode.isCriticalPath && targetNode.isCriticalPath,
        state,
      });
    }
  }

  return {
    nodes,
    edges,
    waves,
    canvasWidth,
    canvasHeight,
    criticalCount: nodes.filter((n) => n.isCriticalPath).length,
    activeCount: nodes.filter(
      (n) => n.task.status === 'running' || n.task.status === 'retrying'
    ).length,
    completedCount: nodes.filter(
      (n) => n.task.status === 'completed' || n.task.status === 'simulated'
    ).length,
  };
}

export function getLatestReasoningTraceLabel(task: Task): string | null {
  if (Array.isArray(task.reasoningTrace) && task.reasoningTrace.length > 0) {
    const active = [...task.reasoningTrace].reverse().find((t) => t.status === 'active');
    const latest = active || task.reasoningTrace[task.reasoningTrace.length - 1];
    if (latest?.label) return latest.label;
  }
  if (task.status === 'running' && task.streamedContent?.trim()) {
    return 'Streaming live output...';
  }
  return null;
}

export function computeNodeElapsedMs(task: Task, nowMs: number): number | null {
  if (typeof task.executionTimeMs === 'number' && task.status !== 'running' && task.status !== 'retrying') {
    return task.executionTimeMs;
  }
  if ((task.status === 'running' || task.status === 'retrying') && task.startedAt) {
    const parsed = Date.parse(task.startedAt);
    if (!Number.isNaN(parsed)) {
      return Math.max(0, nowMs - parsed);
    }
  }
  return null;
}

export function formatElapsedCompact(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}
