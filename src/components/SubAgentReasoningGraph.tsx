import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Brain,
  Calculator,
  CheckCircle2,
  Clock,
  Compass,
  Eye,
  FileCode,
  GitBranch,
  Globe,
  Layers,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Artifact, Mission, Task } from '../types/agent';
import {
  SubAgentGraphNode,
  SubAgentRoleKind,
  buildSubAgentGraphLayout,
  computeNodeElapsedMs,
  formatElapsedCompact,
  getLatestReasoningTraceLabel,
} from '../utils/subAgentGraph';

interface SubAgentReasoningGraphProps {
  mission: Mission;
  animationsEnabled?: boolean;
  onSelectArtifact?: (artifact: Artifact) => void;
  compact?: boolean;
  defaultOpen?: boolean;
}

type GraphFilterMode = 'all' | 'critical' | 'active_context';

function RoleIcon({ kind, className }: { kind: SubAgentRoleKind; className?: string }) {
  switch (kind) {
    case 'researcher':
      return <Globe className={className} />;
    case 'quant':
      return <Calculator className={className} />;
    case 'macro':
      return <Activity className={className} />;
    case 'architect':
      return <Layers className={className} />;
    case 'auditor':
      return <ShieldCheck className={className} />;
    case 'gate':
      return <ShieldAlert className={className} />;
    case 'strategist':
      return <Compass className={className} />;
    default:
      return <Brain className={className} />;
  }
}

function getStatusPresentation(status: Task['status']) {
  switch (status) {
    case 'completed':
      return {
        label: 'Verified',
        border: 'border-emerald-300 bg-emerald-50/55',
        badgeText: 'text-emerald-800',
        dotClass: 'bg-emerald-600',
      };
    case 'running':
      return {
        label: 'Streaming',
        border: 'border-[#C89B2B] bg-amber-50/65 ring-2 ring-[#C89B2B]/15',
        badgeText: 'text-[#8B6608]',
        dotClass: 'bg-[#B48418]',
      };
    case 'retrying':
      return {
        label: 'Recovering',
        border: 'border-amber-400 bg-amber-50/70 ring-2 ring-amber-400/20',
        badgeText: 'text-amber-900',
        dotClass: 'bg-amber-600',
      };
    case 'awaiting_approval':
      return {
        label: 'Approval Gate',
        border: 'border-[#C89B2B] bg-amber-50/75',
        badgeText: 'text-[#8B6608]',
        dotClass: 'bg-[#B48418]',
      };
    case 'simulated':
      return {
        label: 'Simulated',
        border: 'border-amber-300 bg-amber-50/40',
        badgeText: 'text-amber-900',
        dotClass: 'bg-amber-600',
      };
    case 'failed':
      return {
        label: 'Paused / Error',
        border: 'border-rose-300 bg-rose-50/70',
        badgeText: 'text-rose-800',
        dotClass: 'bg-rose-600',
      };
    case 'skipped':
      return {
        label: 'Skipped',
        border: 'border-neutral-200 bg-neutral-100/70 opacity-75',
        badgeText: 'text-neutral-600',
        dotClass: 'bg-neutral-400',
      };
    case 'paused':
      return {
        label: 'Paused',
        border: 'border-neutral-300 bg-neutral-50',
        badgeText: 'text-neutral-700',
        dotClass: 'bg-neutral-500',
      };
    default:
      return {
        label: 'Queued',
        border: 'border-neutral-200 bg-white',
        badgeText: 'text-neutral-500',
        dotClass: 'bg-neutral-300',
      };
  }
}

export const SubAgentReasoningGraph: React.FC<SubAgentReasoningGraphProps> = ({
  mission,
  animationsEnabled = true,
  onSelectArtifact,
  compact = false,
  defaultOpen = true,
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(defaultOpen);
  const [filterMode, setFilterMode] = useState<GraphFilterMode>('all');
  const [zoom, setZoom] = useState<number>(compact ? 0.9 : 1);
  const [pinnedNodeId, setPinnedNodeId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const criticalIds =
    mission.dagAnalysis?.criticalPathIds || mission.understanding?.dagAnalysis?.criticalPathIds;

  const layout = useMemo(
    () => buildSubAgentGraphLayout(mission.tasks, criticalIds),
    [mission.tasks, criticalIds]
  );

  const hasRunningNode = useMemo(
    () =>
      mission.tasks.some((t) => t.status === 'running' || t.status === 'retrying'),
    [mission.tasks]
  );

  useEffect(() => {
    if (!hasRunningNode || !isOpen) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [hasRunningNode, isOpen]);

  // Auto-select currently running node when user hasn't pinned another node
  const autoTargetNodeId = useMemo(() => {
    const running = mission.tasks.find(
      (t) => t.status === 'running' || t.status === 'retrying'
    );
    if (running) return running.id;
    const gate = mission.tasks.find((t) => t.status === 'awaiting_approval');
    if (gate) return gate.id;
    const failed = mission.tasks.find((t) => t.status === 'failed');
    if (failed) return failed.id;
    if (mission.currentStepId && layout.nodes.some((n) => n.task.id === mission.currentStepId)) {
      return mission.currentStepId;
    }
    const lastDone = [...mission.tasks]
      .reverse()
      .find((t) => t.status === 'completed' || t.status === 'simulated');
    return lastDone?.id || mission.tasks[0]?.id || null;
  }, [mission.tasks, mission.currentStepId, layout.nodes]);

  const selectedNodeId =
    pinnedNodeId && layout.nodes.some((n) => n.task.id === pinnedNodeId)
      ? pinnedNodeId
      : autoTargetNodeId;

  const selectedNode: SubAgentGraphNode | null = useMemo(
    () => layout.nodes.find((n) => n.task.id === selectedNodeId) || layout.nodes[0] || null,
    [layout.nodes, selectedNodeId]
  );

  // Filter visibility calculation
  const highlightedNodeIds = useMemo(() => {
    const set = new Set<string>();
    if (filterMode === 'all') {
      layout.nodes.forEach((n) => set.add(n.task.id));
      return set;
    }
    if (filterMode === 'critical') {
      layout.nodes.forEach((n) => {
        if (n.isCriticalPath) set.add(n.task.id);
      });
      return set;
    }
    // active_context: active/gate/failed nodes + their immediate upstream & downstream neighbors
    const seeds = layout.nodes.filter(
      (n) =>
        n.task.status === 'running' ||
        n.task.status === 'retrying' ||
        n.task.status === 'awaiting_approval' ||
        n.task.status === 'failed'
    );
    if (seeds.length === 0 && selectedNode) {
      seeds.push(selectedNode);
    }
    seeds.forEach((s) => {
      set.add(s.task.id);
      s.upstreamIds.forEach((id) => set.add(id));
      s.downstreamIds.forEach((id) => set.add(id));
    });
    return set;
  }, [filterMode, layout.nodes, selectedNode]);

  if (!mission.tasks || mission.tasks.length === 0) {
    return null;
  }

  const nodeMap = new Map<string, SubAgentGraphNode>(
    layout.nodes.map((n) => [n.task.id, n])
  );

  const svgWidth = Math.max(480, Math.round(layout.canvasWidth * zoom));
  const svgHeight = Math.max(200, Math.round(layout.canvasHeight * zoom));

  const renderStatusIcon = (status: Task['status']) => {
    if (status === 'completed') {
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />;
    }
    if (status === 'running') {
      return (
        <span className="w-3.5 h-3.5 border-2 border-[#B48418] border-t-transparent rounded-full animate-spin shrink-0" />
      );
    }
    if (status === 'retrying') {
      return <RefreshCw className="w-3.5 h-3.5 text-amber-700 animate-spin shrink-0" />;
    }
    if (status === 'awaiting_approval' || status === 'simulated') {
      return <ShieldAlert className="w-3.5 h-3.5 text-[#8B6608] shrink-0" />;
    }
    if (status === 'failed') {
      return <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />;
    }
    if (status === 'skipped') {
      return <SkipForward className="w-3.5 h-3.5 text-neutral-400 shrink-0" />;
    }
    return <Clock className="w-3.5 h-3.5 text-neutral-400 shrink-0" />;
  };

  return (
    <section
      data-testid="subagent-reasoning-graph"
      aria-label="Real-time sub-agent reasoning graph"
      className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs"
    >
      {/* Top Toolbar */}
      <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200 bg-white">
        <div className="flex items-start sm:items-center gap-2.5 min-w-0">
          <div className="p-2 rounded-xl bg-amber-50 border border-[#C89B2B]/35 text-[#8B6608] shrink-0">
            <GitBranch className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs sm:text-sm font-semibold text-neutral-950">
                Sub-Agent Reasoning Graph
              </h3>
              {hasRunningNode && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8B6608]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#B48418] animate-pulse" />
                  <span>Live Telemetry</span>
                </span>
              )}
            </div>
            <p className="text-[11px] text-neutral-500 font-mono tabular-nums truncate">
              {layout.waves.length} wave{layout.waves.length === 1 ? '' : 's'} ·{' '}
              {layout.nodes.length} sub-agent{layout.nodes.length === 1 ? '' : 's'} ·{' '}
              {layout.completedCount}/{layout.nodes.length} settled
              {layout.activeCount > 0 ? ` · ${layout.activeCount} active` : ''}
              {layout.criticalCount > 0 ? ` · ${layout.criticalCount} critical path` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isOpen && (
            <>
              <div
                role="group"
                aria-label="Filter graph nodes"
                className="inline-flex items-center rounded-lg bg-neutral-100 border border-neutral-200 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setFilterMode('all')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filterMode === 'all'
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('critical')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filterMode === 'critical'
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Critical Path
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('active_context')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    filterMode === 'active_context'
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-600 hover:text-neutral-950'
                  }`}
                >
                  Active Branch
                </button>
              </div>

              <div className="inline-flex items-center rounded-lg border border-neutral-200 bg-neutral-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.65, Number((z - 0.15).toFixed(2))))}
                  title="Zoom out"
                  aria-label="Zoom out reasoning graph"
                  className="p-1.5 rounded text-neutral-600 hover:text-neutral-950 hover:bg-white cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="px-2 py-1 text-[11px] font-mono text-neutral-700 hover:text-neutral-950 tabular-nums cursor-pointer whitespace-nowrap shrink-0"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(1.35, Number((z + 0.15).toFixed(2))))}
                  title="Zoom in"
                  aria-label="Zoom in reasoning graph"
                  className="p-1.5 rounded text-neutral-600 hover:text-neutral-950 hover:bg-white cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          )}

          {compact && (
            <button
              type="button"
              onClick={() => setIsOpen((prev) => !prev)}
              aria-expanded={isOpen}
              className="min-h-[32px] px-3 py-1 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-medium text-neutral-800 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isOpen ? 'Hide Graph' : 'Show Graph'}
            </button>
          )}
        </div>
      </div>

      {isOpen && (
        <>
          {/* Interactive SVG Topological DAG Canvas */}
          <div className="bg-[#FAFAFA] overflow-x-auto overflow-y-auto max-h-[520px]">
            <svg
              width={svgWidth}
              height={svgHeight}
              viewBox={`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`}
              className="block select-none"
              role="region"
              aria-label="Sub-agent DAG dependency graph"
            >
              <defs>
                <pattern
                  id={`dot-grid-${mission.id}`}
                  width="20"
                  height="20"
                  patternUnits="userSpaceOnUse"
                >
                  <circle cx="1" cy="1" r="0.85" fill="#d4d4d4" />
                </pattern>
                <marker
                  id={`arrow-idle-${mission.id}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 8 5 L 0 9 z" fill="#a3a3a3" />
                </marker>
                <marker
                  id={`arrow-done-${mission.id}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 8 5 L 0 9 z" fill="#059669" />
                </marker>
                <marker
                  id={`arrow-active-${mission.id}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 8 5 L 0 9 z" fill="#b48418" />
                </marker>
                <marker
                  id={`arrow-blocked-${mission.id}`}
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 8 5 L 0 9 z" fill="#e11d48" />
                </marker>
              </defs>

              <rect
                x="0"
                y="0"
                width={layout.canvasWidth}
                height={layout.canvasHeight}
                fill={`url(#dot-grid-${mission.id})`}
              />

              {/* Wave Column Headers */}
              {layout.waves.map((wave) => (
                <g key={`wave-hdr-${wave.waveIndex}`}>
                  <line
                    x1={wave.x}
                    y1={12}
                    x2={wave.x}
                    y2={layout.canvasHeight - 12}
                    stroke="#e5e5e5"
                    strokeDasharray="3 4"
                    strokeWidth={1}
                  />
                  <text
                    x={wave.x + 6}
                    y={28}
                    fontSize="11"
                    fontWeight="600"
                    fill={wave.hasActiveNode ? '#8B6608' : '#525252'}
                    className="font-mono"
                  >
                    {`WAVE ${wave.waveIndex + 1}${wave.isParallel ? ` · PARALLEL ×${wave.nodeCount}` : ''}`}
                  </text>
                </g>
              ))}

              {/* Directed Dependency Edges */}
              {layout.edges.map((edge) => {
                const touchesSelected =
                  selectedNode &&
                  (edge.fromId === selectedNode.task.id || edge.toId === selectedNode.task.id);
                const matchesFilter =
                  highlightedNodeIds.has(edge.fromId) && highlightedNodeIds.has(edge.toId);
                const opacity = !matchesFilter
                  ? 0.16
                  : selectedNode && !touchesSelected && edge.state !== 'active'
                  ? 0.45
                  : 0.95;

                const strokeColor =
                  edge.state === 'active'
                    ? '#b48418'
                    : edge.state === 'done'
                    ? '#059669'
                    : edge.state === 'blocked'
                    ? '#e11d48'
                    : edge.isCritical
                    ? '#525252'
                    : '#bdbdbd';

                const markerId =
                  edge.state === 'active'
                    ? `url(#arrow-active-${mission.id})`
                    : edge.state === 'done'
                    ? `url(#arrow-done-${mission.id})`
                    : edge.state === 'blocked'
                    ? `url(#arrow-blocked-${mission.id})`
                    : `url(#arrow-idle-${mission.id})`;

                const pathD = `M ${edge.x1} ${edge.y1} C ${edge.cx1} ${edge.cy1}, ${edge.cx2} ${edge.cy2}, ${edge.x2} ${edge.y2}`;

                return (
                  <g key={edge.id} opacity={opacity}>
                    <path
                      d={pathD}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={
                        edge.state === 'active' || touchesSelected
                          ? 2.25
                          : edge.isCritical
                          ? 1.9
                          : 1.4
                      }
                      strokeDasharray={
                        edge.state === 'active'
                          ? '6 4'
                          : edge.state === 'blocked'
                          ? '4 4'
                          : undefined
                      }
                      markerEnd={markerId}
                    >
                      {edge.state === 'active' && animationsEnabled && (
                        <animate
                          attributeName="stroke-dashoffset"
                          from="20"
                          to="0"
                          dur="0.9s"
                          repeatCount="indefinite"
                        />
                      )}
                    </path>
                  </g>
                );
              })}

              {/* Sub-Agent Node Cards */}
              {layout.nodes.map((node) => {
                const { task } = node;
                const isSelected = selectedNode?.task.id === task.id;
                const isDimmed = !highlightedNodeIds.has(task.id);
                const statusInfo = getStatusPresentation(task.status);
                const traceLabel = getLatestReasoningTraceLabel(task);
                const elapsedMs = computeNodeElapsedMs(task, nowMs);

                return (
                  <foreignObject
                    key={task.id}
                    x={node.x - 4}
                    y={node.y - 4}
                    width={node.width + 8}
                    height={node.height + 8}
                    overflow="visible"
                  >
                    <div className="p-1 w-full h-full">
                      <button
                        type="button"
                        data-testid={`graph-node-${task.id}`}
                        aria-pressed={isSelected}
                        onClick={() => setPinnedNodeId(task.id)}
                        className={`w-full h-full rounded-xl border text-left px-3 py-2.5 flex flex-col justify-between transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B48418] ${
                          statusInfo.border
                        } ${
                          isSelected
                            ? 'ring-2 ring-neutral-950 border-neutral-950 shadow-sm'
                            : 'hover:border-neutral-400'
                        } ${isDimmed ? 'opacity-30' : 'opacity-100'}`}
                      >
                        {/* Top row: Role + Status */}
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold text-neutral-700 truncate">
                            <RoleIcon kind={node.role.kind} className="w-3 h-3 text-[#8B6608] shrink-0" />
                            <span className="text-neutral-400">
                              {String(node.stepNumber).padStart(2, '0')}
                            </span>
                            <span className="truncate">{node.role.label}</span>
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-medium shrink-0 ${statusInfo.badgeText}`}
                          >
                            {renderStatusIcon(task.status)}
                            <span>{statusInfo.label}</span>
                          </span>
                        </div>

                        {/* Middle: Step Title */}
                        <div className="text-[12px] font-semibold text-neutral-950 leading-snug line-clamp-2 w-full">
                          {task.title}
                        </div>

                        {/* Bottom: Live trace micro-line + tabular metadata */}
                        <div className="w-full space-y-0.5">
                          {traceLabel && (
                            <div className="text-[10px] text-[#7A5806] truncate font-medium">
                              {traceLabel}
                            </div>
                          )}
                          <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-neutral-500 tabular-nums">
                            <span className="truncate">
                              {task.tool}
                              {node.isCriticalPath ? ' · critical' : ''}
                            </span>
                            <span className="shrink-0 text-neutral-700 font-medium">
                              {elapsedMs !== null
                                ? formatElapsedCompact(elapsedMs)
                                : `${task.estimatedDurationSec}s est`}
                            </span>
                          </div>
                        </div>
                      </button>
                    </div>
                  </foreignObject>
                );
              })}
            </svg>
          </div>

          {/* Interactive Selected Sub-Agent Reasoning Inspector */}
          {selectedNode && (
            <div
              data-testid="subagent-node-inspector"
              className="p-4 sm:p-5 border-t border-neutral-200 bg-white space-y-4"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-neutral-600">
                    <span className="font-semibold text-[#8B6608] inline-flex items-center gap-1">
                      <RoleIcon kind={selectedNode.role.kind} className="w-3.5 h-3.5" />
                      {selectedNode.role.label}
                    </span>
                    <span>·</span>
                    <span>Step {String(selectedNode.stepNumber).padStart(2, '0')}</span>
                    <span>·</span>
                    <span>{selectedNode.task.stage}</span>
                    <span>·</span>
                    <span>{selectedNode.role.engineLabel}</span>
                    {selectedNode.isCriticalPath && (
                      <>
                        <span>·</span>
                        <span className="font-semibold text-neutral-950">Critical path</span>
                      </>
                    )}
                  </div>
                  <h4 className="text-sm sm:text-base font-semibold text-neutral-950">
                    {selectedNode.task.title}
                  </h4>
                  <p className="text-xs text-neutral-600 leading-relaxed max-w-[78ch]">
                    {selectedNode.task.description}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {pinnedNodeId && autoTargetNodeId && pinnedNodeId !== autoTargetNodeId && (
                    <button
                      type="button"
                      onClick={() => setPinnedNodeId(null)}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 border border-[#C89B2B]/45 text-[11px] font-medium text-[#8B6608] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>Follow Active</span>
                    </button>
                  )}

                  {selectedNode.task.outputArtifact && onSelectArtifact && (
                    <button
                      type="button"
                      onClick={() => onSelectArtifact(selectedNode.task.outputArtifact!)}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Inspect Output</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Upstream & Downstream Graph Edges Traversal */}
              {(selectedNode.upstreamIds.length > 0 || selectedNode.downstreamIds.length > 0) && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] pt-1 border-t border-neutral-100">
                  {selectedNode.upstreamIds.map((upId) => {
                    const up = nodeMap.get(upId);
                    if (!up) return null;
                    return (
                      <button
                        key={`up-${upId}`}
                        type="button"
                        onClick={() => setPinnedNodeId(upId)}
                        className="px-2.5 py-1 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 text-neutral-700 font-mono inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span className="text-neutral-400">In:</span>
                        <span>
                          #{String(up.stepNumber).padStart(2, '0')} {up.role.label}
                        </span>
                      </button>
                    );
                  })}

                  {selectedNode.downstreamIds.map((dnId) => {
                    const dn = nodeMap.get(dnId);
                    if (!dn) return null;
                    return (
                      <button
                        key={`dn-${dnId}`}
                        type="button"
                        onClick={() => setPinnedNodeId(dnId)}
                        className="px-2.5 py-1 rounded-lg bg-neutral-50 hover:bg-neutral-100 border border-neutral-200 text-neutral-700 font-mono inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <ArrowRight className="w-3 h-3 text-[#B48418]" />
                        <span>
                          #{String(dn.stepNumber).padStart(2, '0')} {dn.role.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Live Sub-Agent Reasoning Trace + Output Reasoning */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono text-neutral-600">
                    <span className="font-semibold text-neutral-900 inline-flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#B48418]" />
                      Real-Time Reasoning Trace
                    </span>
                    <span className="tabular-nums">
                      {computeNodeElapsedMs(selectedNode.task, nowMs) !== null
                        ? `${formatElapsedCompact(computeNodeElapsedMs(selectedNode.task, nowMs))} elapsed`
                        : `${selectedNode.task.estimatedDurationSec}s est`}
                    </span>
                  </div>

                  {selectedNode.task.reasoningTrace && selectedNode.task.reasoningTrace.length > 0 ? (
                    <ol className="space-y-2">
                      {selectedNode.task.reasoningTrace.map((trace) => (
                        <li key={trace.id} className="flex items-start gap-2 text-xs">
                          <span className="mt-1 shrink-0">
                            {trace.status === 'active' ? (
                              <span className="block w-2 h-2 rounded-full bg-[#B48418] animate-pulse" />
                            ) : trace.status === 'failed' ? (
                              <span className="block w-2 h-2 rounded-full bg-rose-600" />
                            ) : trace.status === 'warn' ? (
                              <span className="block w-2 h-2 rounded-full bg-amber-600" />
                            ) : (
                              <span className="block w-2 h-2 rounded-full bg-emerald-600" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium text-neutral-900">
                                <span className="font-mono text-[10px] text-neutral-500 mr-1.5">
                                  {trace.phase}
                                </span>
                                {trace.label}
                              </span>
                              {typeof trace.elapsedMs === 'number' && (
                                <span className="font-mono text-[10px] text-neutral-500 tabular-nums shrink-0">
                                  +{formatElapsedCompact(trace.elapsedMs)}
                                </span>
                              )}
                            </div>
                            {trace.detail && (
                              <p className="text-[11px] text-neutral-600 leading-snug mt-0.5 break-words">
                                {trace.detail}
                              </p>
                            )}
                          </div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="text-xs text-neutral-500">
                      {selectedNode.task.status === 'pending'
                        ? selectedNode.upstreamIds.length > 0
                          ? `Waiting for ${selectedNode.upstreamIds.length} upstream dependency step(s) before dispatching.`
                          : 'Queued for dispatch in this execution wave.'
                        : selectedNode.task.logs && selectedNode.task.logs.length > 0
                        ? selectedNode.task.logs[0]
                        : 'Execution trace recorded in step telemetry.'}
                    </p>
                  )}
                </div>

                {/* Live Cognitive / Verification Summary */}
                <div className="rounded-xl border border-neutral-200 bg-neutral-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono text-neutral-600">
                    <span className="font-semibold text-neutral-900 inline-flex items-center gap-1.5">
                      <FileCode className="w-3.5 h-3.5 text-[#B48418]" />
                      {selectedNode.task.status === 'running' && selectedNode.task.streamedContent
                        ? 'Live Output Stream'
                        : 'Sub-Agent Summary & Verification'}
                    </span>
                    <span className="truncate max-w-[160px] text-neutral-500">
                      {selectedNode.task.expectedArtifact}
                    </span>
                  </div>

                  {selectedNode.task.status === 'running' && selectedNode.task.streamedContent ? (
                    <pre className="text-[11px] font-mono text-neutral-800 whitespace-pre-wrap leading-relaxed max-h-36 overflow-y-auto bg-white border border-neutral-200 rounded-lg p-2.5">
                      {selectedNode.task.streamedContent.slice(-650)}
                    </pre>
                  ) : selectedNode.task.reasoning ? (
                    <div className="space-y-2 text-xs text-neutral-800 leading-relaxed">
                      <p>{selectedNode.task.reasoning}</p>
                      {selectedNode.task.verificationEvidence && (
                        <p className="text-[11px] font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                          {selectedNode.task.verificationEvidence}
                        </p>
                      )}
                    </div>
                  ) : selectedNode.task.error ? (
                    <p className="text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg p-2.5">
                      {selectedNode.task.error}
                    </p>
                  ) : (
                    <p className="text-xs text-neutral-500">
                      Target output: <span className="font-mono">{selectedNode.task.expectedArtifact}</span>.
                      Live reasoning and verification evidence appear here as this sub-agent runs.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
