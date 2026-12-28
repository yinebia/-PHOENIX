import React, { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  Terminal,
  FileCode,
  GitBranch,
  Eye,
  AlertCircle,
  Calculator,
  ShieldAlert,
  Brain,
  Compass,
  SkipForward,
  RefreshCw,
  Zap,
  AlertTriangle,
  Layers,
} from 'lucide-react';
import {
  Task,
  Mission,
  Artifact,
  PhoenixStage,
  ResponseFeedbackRating,
} from '../types/agent';
import { SpeechState } from '../utils/speech';
import { ResponseActionBar } from './ResponseActionBar';
import { SubAgentReasoningGraph } from './SubAgentReasoningGraph';

interface TaskPlannerViewProps {
  mission: Mission;
  onSelectArtifact?: (artifact: Artifact) => void;
  onRateResponse?: (
    responseId: string,
    rating: ResponseFeedbackRating | null,
    label?: string,
    snippet?: string
  ) => void;
  speechState?: SpeechState;
  onSpeak?: (responseId: string, text: string, label?: string) => void;
  onPauseSpeech?: () => void;
  onResumeSpeech?: () => void;
  onStopSpeech?: () => void;
  onReplaySpeech?: (responseId: string, text: string, label?: string) => void;
}

export const TaskPlannerView: React.FC<TaskPlannerViewProps> = ({
  mission,
  onSelectArtifact,
  onRateResponse,
  speechState,
  onSpeak,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onReplaySpeech,
}) => {
  const [viewMode, setViewMode] = useState<'cards' | 'dag'>('cards');
  const [expandedTaskId, setExpandedTaskId] = useState<string | null>(
    mission.currentStepId || null
  );

  const safeSpeechState: SpeechState = speechState || {
    supported: false,
    status: 'idle',
    activeId: null,
    lastPlayedId: null,
    isSequence: false,
    queueIndex: 0,
    queueTotal: 0,
    error: null,
  };
  const understandingRespId = `resp-understanding-${mission.id}`;
  const isUnderstandingSpeaking = safeSpeechState.activeId === understandingRespId;

  const getStatusIcon = (status: Task['status']) => {
    switch (status) {
      case 'completed':
        return <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />;
      case 'simulated':
        return <ShieldAlert className="w-5 h-5 text-amber-700 shrink-0" />;
      case 'running':
        return (
          <div className="relative flex items-center justify-center shrink-0">
            <div className="w-5 h-5 rounded-full border-2 border-[#C89B2B] border-t-transparent animate-spin" />
            <div className="absolute w-2 h-2 rounded-full bg-[#C89B2B]" />
          </div>
        );
      case 'retrying':
        return (
          <div className="relative flex items-center justify-center shrink-0">
            <div className="w-5 h-5 rounded-full border-2 border-amber-600 border-t-transparent animate-spin" />
            <div className="absolute w-2 h-2 rounded-full bg-amber-600" />
          </div>
        );
      case 'awaiting_approval':
        return <ShieldAlert className="w-5 h-5 text-[#B48418] shrink-0 animate-pulse" />;
      case 'skipped':
        return <SkipForward className="w-5 h-5 text-neutral-400 shrink-0" />;
      case 'paused':
        return <Clock className="w-5 h-5 text-[#B48418] shrink-0" />;
      case 'failed':
        return <AlertCircle className="w-5 h-5 text-rose-600 shrink-0" />;
      default:
        return <Circle className="w-5 h-5 text-neutral-300 shrink-0" />;
    }
  };

  const getStageBadgeColor = (stage?: PhoenixStage) => {
    switch (stage) {
      case 'UNDERSTAND':
      case 'STRATEGISE':
      case 'EXECUTE':
      case 'COORDINATE':
        return 'text-neutral-800 bg-neutral-100 border-neutral-200';
      case 'VERIFY_RECOVER':
        return 'text-[#8B6608] bg-amber-50 border-[#C89B2B]/40';
      case 'DELIVER':
        return 'text-emerald-800 bg-emerald-50 border-emerald-200';
      default:
        return 'text-neutral-600 bg-neutral-100 border-neutral-200';
    }
  };

  const isRealTool = (task: Task) => task.toolType === 'REAL';
  const isAiSynthesis = (task: Task) => task.toolType === 'LLM_REASONING';
  const dagAnalysis = mission.dagAnalysis || mission.understanding?.dagAnalysis;
  const deadlineAssessment =
    mission.deadlineAssessment || mission.understanding?.deadlineAssessment;

  return (
    <div className="space-y-6">
      {/* Stage 1 & 2: Understand & Strategise Intelligence Card */}
      {mission.understanding && (
        <div
          className={`bg-white border rounded-2xl p-5 sm:p-6 space-y-4 transition-all shadow-xs ${
            isUnderstandingSpeaking
              ? 'border-[#C89B2B] ring-2 ring-[#C89B2B]/15'
              : 'border-neutral-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-[#B48418]" />
              <h3 className="font-semibold text-sm text-neutral-950 uppercase tracking-wider">
                Stage 1 &amp; 2 · Goal Understanding &amp; Strategy
              </h3>
            </div>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-50 text-[#8B6608] border border-[#C89B2B]/35 font-semibold">
              INTENTION ANALYSIS
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
              <div className="text-[10px] font-mono text-[#8B6608] uppercase font-semibold">
                Intended Outcome
              </div>
              <p className="text-neutral-800 font-sans leading-relaxed">
                {mission.understanding.intendedOutcome}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
              <div className="text-[10px] font-mono text-[#8B6608] uppercase font-semibold flex items-center gap-1">
                <Compass className="w-3 h-3" />
                Strategic Approach
              </div>
              <p className="text-neutral-800 font-sans leading-relaxed">
                {mission.understanding.strategySummary}
              </p>
            </div>
          </div>

          {(mission.understanding.suppliedInformation?.length ||
            mission.understanding.contradictionsDetected?.length) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              {mission.understanding.suppliedInformation &&
                mission.understanding.suppliedInformation.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                    <span className="text-[10px] font-mono text-emerald-800 uppercase font-semibold block">
                      User-Supplied Requirements Extracted
                    </span>
                    <ul className="space-y-1 text-emerald-950 font-sans">
                      {mission.understanding.suppliedInformation.map((info, idx) => (
                        <li key={idx}>• {info}</li>
                      ))}
                    </ul>
                  </div>
                )}

              {mission.understanding.contradictionsDetected &&
                mission.understanding.contradictionsDetected.length > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 space-y-1">
                    <span className="text-[10px] font-mono text-rose-800 uppercase font-semibold block">
                      Contradictions Detected in Goal
                    </span>
                    <ul className="space-y-1 text-rose-900 font-sans">
                      {mission.understanding.contradictionsDetected.map((c, idx) => (
                        <li key={idx}>! {c}</li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1">
              <span className="text-[10px] font-mono text-[#8B6608] uppercase font-semibold block">
                Resource Constraints
              </span>
              <ul className="space-y-1 text-neutral-700 font-sans">
                {mission.understanding.resourceConstraints.map((c, idx) => (
                  <li key={idx}>• {c}</li>
                ))}
              </ul>
            </div>

            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1">
              <span className="text-[10px] font-mono text-emerald-800 uppercase font-semibold block">
                Opportunities
              </span>
              <ul className="space-y-1 text-neutral-700 font-sans">
                {mission.understanding.opportunities.map((o, idx) => (
                  <li key={idx}>+ {o}</li>
                ))}
              </ul>
            </div>

            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1">
              <span className="text-[10px] font-mono text-rose-800 uppercase font-semibold block">
                Risks &amp; Unprovided Placeholders
              </span>
              <ul className="space-y-1 text-neutral-700 font-sans">
                {mission.understanding.risks.map((r, idx) => (
                  <li key={`r-${idx}`}>! {r}</li>
                ))}
                {mission.understanding.missingInformation.map((m, idx) => (
                  <li key={`m-${idx}`} className="text-neutral-500">
                    ? {m}
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <ResponseActionBar
            responseId={understandingRespId}
            missionId={mission.id}
            label="Stage 1 & 2 Intention Analysis"
            textToCopy={`Intended Outcome: ${mission.understanding.intendedOutcome}\n\nStrategy: ${mission.understanding.strategySummary}\n\nSupplied: ${(mission.understanding.suppliedInformation || []).join('; ') || 'None'}\nMissing/Placeholders: ${mission.understanding.missingInformation.join('; ') || 'None'}`}
            textToSpeak={`Intended outcome: ${mission.understanding.intendedOutcome}. Strategy: ${mission.understanding.strategySummary}.`}
            currentRating={mission.responseFeedback?.[understandingRespId]?.rating}
            onRate={onRateResponse}
            speechState={safeSpeechState}
            onSpeak={onSpeak}
            onPauseSpeech={onPauseSpeech}
            onResumeSpeech={onResumeSpeech}
            onStopSpeech={onStopSpeech}
            onReplaySpeech={onReplaySpeech}
          />
        </div>
      )}

      {/* Parallel DAG Speed & Deadline Intelligence Card */}
      {(dagAnalysis || deadlineAssessment) && (
        <div className="bg-white border border-neutral-200 rounded-2xl p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-[#B48418]" />
              <h3 className="font-semibold text-sm text-neutral-950 uppercase tracking-wider">
                Parallel Wave &amp; Critical-Path Optimization
              </h3>
            </div>
            {dagAnalysis && (
              <span className="text-[11px] font-mono px-2.5 py-0.5 rounded bg-neutral-100 text-neutral-800 border border-neutral-200 tabular-nums">
                {dagAnalysis.totalWaves} Wave(s) · Max Concurrency: {dagAnalysis.maxParallelism}x
              </span>
            )}
          </div>

          {dagAnalysis && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                <span className="text-[10px] text-neutral-500 uppercase block">Sequential Est.</span>
                <span className="text-neutral-950 font-bold text-sm tabular-nums">
                  {(dagAnalysis.estimatedSequentialMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                <span className="text-[10px] text-[#8B6608] uppercase block">Parallel Wave Est.</span>
                <span className="text-neutral-950 font-bold text-sm tabular-nums">
                  {(dagAnalysis.estimatedParallelMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                <span className="text-[10px] text-emerald-800 uppercase block">Est. Time Saved</span>
                <span className="text-emerald-900 font-bold text-sm tabular-nums">
                  {(dagAnalysis.estimatedTimeSavedMs / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                <span className="text-[10px] text-neutral-500 uppercase block">Critical Path</span>
                <span className="text-neutral-950 font-bold text-sm tabular-nums">
                  {dagAnalysis.criticalPathIds.length} steps (
                  {(dagAnalysis.criticalPathEstimateMs / 1000).toFixed(1)}s)
                </span>
              </div>
            </div>
          )}

          {deadlineAssessment && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                deadlineAssessment.realistic
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] font-bold">
                <span className="flex items-center gap-1.5">
                  {deadlineAssessment.realistic ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 text-[#B48418]" />
                  )}
                  <span>
                    Deadline Target ({deadlineAssessment.requestedDeadline}):{' '}
                    {deadlineAssessment.realistic ? 'FEASIBLE' : 'UNREALISTIC WITHOUT COMPROMISE'}
                  </span>
                </span>
                <span className="text-neutral-700 tabular-nums">
                  Fastest Safe Est: {(deadlineAssessment.fastestAchievableMs / 1000).toFixed(1)}s
                </span>
              </div>
              <p className="font-sans leading-relaxed text-neutral-800">
                {deadlineAssessment.explanation}
              </p>
              {deadlineAssessment.alternativePlan && (
                <p className="font-sans text-[11px] text-neutral-700 border-t border-neutral-200 pt-1.5">
                  <strong className="font-mono text-neutral-950">Fastest Safe Alternative:</strong>{' '}
                  {deadlineAssessment.alternativePlan}
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Header bar with summary, progress bar & view toggle */}
      {(() => {
        const totalSteps = mission.tasks.length;
        const completedSteps = mission.tasks.filter((t) => t.status === 'completed').length;
        const simulatedStepsCount = mission.tasks.filter((t) => t.status === 'simulated').length;
        const completionPct = totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;
        return (
          <div className="bg-white border border-neutral-200 p-4 rounded-xl shadow-xs space-y-3.5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-[#B48418]" />
                  <h3 className="font-semibold text-base text-neutral-950">
                    Six-Stage Coordinated Execution Graph
                  </h3>
                  <span className="text-xs font-mono text-[#8B6608] px-2 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/35 tabular-nums">
                    {totalSteps} Steps
                  </span>
                </div>
                <p className="text-xs text-neutral-600 mt-1 font-sans">
                  Distinguishes genuine backend tools, AI synthesis deliverables, simulated workflows, and human approval gates.
                </p>
              </div>

              <div className="flex items-center gap-2 self-stretch sm:self-auto justify-end">
                <div className="flex items-center p-0.5 rounded-lg bg-neutral-100 border border-neutral-200">
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className={`px-3 py-1 rounded text-xs font-mono transition-all cursor-pointer ${
                      viewMode === 'cards'
                        ? 'bg-neutral-950 text-white font-semibold'
                        : 'text-neutral-600 hover:text-neutral-950'
                    }`}
                  >
                    Step Cards
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('dag')}
                    className={`px-3 py-1 rounded text-xs font-mono transition-all cursor-pointer ${
                      viewMode === 'dag'
                        ? 'bg-neutral-950 text-white font-semibold'
                        : 'text-neutral-600 hover:text-neutral-950'
                    }`}
                  >
                    Interactive Flow
                  </button>
                </div>
              </div>
            </div>

            {/* Visual Task Completion Progress Bar */}
            <div className="pt-3 border-t border-neutral-100 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-neutral-700">
                  Mission Step Progress
                </span>
                <span className="font-mono text-neutral-800 tabular-nums">
                  {completedSteps}/{totalSteps} tasks completed
                  {simulatedStepsCount > 0 ? ` · ${simulatedStepsCount} simulated only` : ''} ·{' '}
                  <strong className={completionPct === 100 && totalSteps > 0 ? 'text-emerald-700' : 'text-[#8B6608]'}>
                    {completionPct}%
                  </strong>
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Completed tasks progress"
                aria-valuenow={completionPct}
                aria-valuemin={0}
                aria-valuemax={100}
                className="w-full h-2.5 rounded-full bg-neutral-100 border border-neutral-200 overflow-hidden"
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out ${
                    completionPct === 100 && totalSteps > 0
                      ? 'bg-emerald-600'
                      : 'bg-[#C89B2B]'
                  }`}
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>
          </div>
        );
      })()}

      {/* Sub-Agent DAG Reasoning Graph View */}
      {viewMode === 'dag' && (
        <SubAgentReasoningGraph
          mission={mission}
          onSelectArtifact={onSelectArtifact}
          defaultOpen
        />
      )}

      {/* Step Cards List View */}
      <div className="space-y-3">
        {mission.tasks.map((task, idx) => {
          const isCurrent = mission.currentStepId === task.id;
          const isExpanded = expandedTaskId === task.id;
          const isReal = isRealTool(task);
          const isAi = isAiSynthesis(task);

          return (
            <div
              key={task.id}
              className={`bg-white rounded-xl border transition-all overflow-hidden shadow-2xs ${
                task.status === 'awaiting_approval'
                  ? 'border-[#C89B2B] bg-amber-50/30'
                  : isCurrent
                  ? 'border-[#C89B2B] ring-1 ring-[#C89B2B]/25'
                  : task.status === 'failed'
                  ? 'border-rose-300 bg-rose-50/30'
                  : 'border-neutral-200 hover:border-neutral-300'
              }`}
            >
              <div
                className="p-4 sm:p-5 flex items-start justify-between gap-3 cursor-pointer select-none"
                onClick={() => setExpandedTaskId(isExpanded ? null : task.id)}
              >
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className="pt-0.5">{getStatusIcon(task.status)}</div>
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono text-neutral-500">
                        STEP #{idx + 1}
                      </span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded border uppercase ${getStageBadgeColor(
                          task.stage
                        )}`}
                      >
                        {task.stage || task.phase}
                      </span>
                      {isReal ? (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 font-semibold flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                          REAL BACKEND TOOL
                        </span>
                      ) : isAi ? (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-50 text-[#8B6608] border border-[#C89B2B]/35 font-semibold">
                          AI SYNTHESIS
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200">
                          {task.status === 'simulated' ? 'SIMULATED ONLY · NOT EXECUTED' : 'SIMULATED WORKFLOW'}
                        </span>
                      )}

                      {typeof task.waveIndex === 'number' && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-neutral-100 text-neutral-700 border border-neutral-200 flex items-center gap-1">
                          <Layers className="w-3 h-3" />
                          WAVE #{task.waveIndex + 1}
                        </span>
                      )}

                      {task.isCriticalPath && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-neutral-950 text-white font-semibold">
                          CRITICAL PATH
                        </span>
                      )}

                      {task.canRunInParallel && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-neutral-100 text-neutral-700 border border-neutral-200">
                          PARALLEL READY
                        </span>
                      )}

                      {task.reusedCachedResult && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                          CACHED REUSE
                        </span>
                      )}

                      {task.requiresApproval && (
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded border flex items-center gap-1 ${
                            task.approvalStatus === 'approved'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : task.approvalStatus === 'rejected'
                              ? 'bg-neutral-100 text-neutral-600 border-neutral-200'
                              : 'bg-amber-50 text-[#8B6608] border-[#C89B2B]/50 font-semibold'
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" />
                          {task.approvalStatus === 'approved'
                            ? 'OPERATOR APPROVED'
                            : task.approvalStatus === 'rejected'
                            ? 'OPERATOR DECLINED'
                            : 'APPROVAL GATE'}
                        </span>
                      )}
                    </div>
                    <h4 className="font-semibold text-sm sm:text-base text-neutral-950 truncate">
                      {task.title}
                    </h4>
                    <p className="text-xs text-neutral-600 font-sans line-clamp-1">
                      {task.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="text-right hidden sm:block">
                    <div className="text-[11px] font-mono text-neutral-500 flex items-center justify-end gap-1 tabular-nums">
                      <Clock className="w-3 h-3 text-neutral-400" />
                      {typeof task.executionTimeMs === 'number'
                        ? `${Math.round(task.executionTimeMs)}ms actual`
                        : `${task.estimatedDurationSec}s est`}
                    </div>
                    <span className="text-[10px] font-mono text-[#8B6608] uppercase font-semibold">
                      {task.tool}
                    </span>
                  </div>
                  <span className="text-neutral-400 text-xs font-mono ml-1">
                    {isExpanded ? '▲' : '▼'}
                  </span>
                </div>
              </div>

              {/* Expanded Details Pane */}
              {isExpanded && (
                <div className="px-5 pb-5 pt-3 border-t border-neutral-200 bg-neutral-50/70 space-y-4">
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono text-neutral-500 uppercase">
                      Operational Specification:
                    </div>
                    <p className="text-xs text-neutral-800 leading-relaxed font-sans bg-white p-3 rounded-lg border border-neutral-200">
                      {task.description}
                    </p>
                  </div>

                  {task.dependencies && task.dependencies.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                      <span className="text-neutral-500 uppercase">Coordinated Upstream Inputs:</span>
                      {task.dependencies.map((dep) => (
                        <span
                          key={dep}
                          className="px-2 py-0.5 rounded bg-white border border-neutral-200 text-neutral-800"
                        >
                          {dep}
                        </span>
                      ))}
                    </div>
                  )}

                  {task.requiresApproval && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-sans text-amber-950 space-y-1">
                      <div className="font-mono text-[11px] font-bold text-[#8B6608] uppercase flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Human Approval Policy ({task.approvalActionType || 'Sensitive Action'})
                      </div>
                      <p>{task.approvalReason || 'Requires explicit operator confirmation before execution.'}</p>
                    </div>
                  )}

                  {isReal && task.toolOutput && (
                    <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2 font-mono text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-emerald-800 font-bold flex items-center gap-1.5 uppercase text-[11px]">
                          <Calculator className="w-3.5 h-3.5" />
                          Genuine Tool Execution Evidence
                        </span>
                        <span className="px-2 py-0.5 rounded bg-white text-emerald-800 text-[10px] border border-emerald-200">
                          {task.verificationPassed ? 'VERIFIED PASS' : 'VERIFICATION FAILED'}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 text-[11px]">
                        <div className="bg-white p-2 rounded border border-emerald-200/70">
                          <span className="text-neutral-500 text-[10px] block">Tool Name</span>
                          <span className="text-neutral-950 font-bold">{task.tool}</span>
                        </div>
                        <div className="bg-white p-2 rounded border border-emerald-200/70">
                          <span className="text-neutral-500 text-[10px] block">Input</span>
                          <span className="text-neutral-800 font-semibold break-all">
                            {task.toolInput?.expression ||
                              task.toolOutput.inputExpression ||
                              task.toolInput?.fileName ||
                              (task.toolInput?.artifactsChecked !== undefined
                                ? `${task.toolInput.artifactsChecked} artifacts`
                                : JSON.stringify(task.toolInput || {}))}
                          </span>
                        </div>
                        <div className="bg-white p-2 rounded border border-emerald-200/70">
                          <span className="text-neutral-500 text-[10px] block">Actual Output</span>
                          <span className="text-emerald-800 font-bold text-xs break-all">
                            {task.toolOutput.result !== undefined
                              ? String(task.toolOutput.result)
                              : task.toolOutput.passedArtifacts !== undefined
                              ? `${task.toolOutput.passedArtifacts}/${task.toolOutput.artifactsChecked} Validated`
                              : task.toolOutput.byteLength !== undefined
                              ? `${task.toolOutput.fileName}: ${task.toolOutput.byteLength}B OK`
                              : JSON.stringify(task.toolOutput)}
                          </span>
                        </div>
                      </div>
                      {task.verificationEvidence && (
                        <div className="text-[11px] text-emerald-900">
                          Verification: <span className="font-semibold">{task.verificationEvidence}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {task.error && (
                    <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 font-mono text-xs text-rose-800 space-y-1.5">
                      <div className="font-bold flex items-center gap-1.5 uppercase text-[11px]">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                        Recorded Execution Error {(task.retryCount || 0) > 0 ? `(Retries: ${task.retryCount})` : ''}
                      </div>
                      <p className="font-sans text-rose-900">{task.error}</p>
                      {task.recoveryStrategy && (
                        <div className="pt-1 border-t border-rose-200 text-amber-900 font-sans flex items-start gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5 text-[#B48418] shrink-0 mt-0.5" />
                          <span>{task.recoveryStrategy}</span>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                      <span className="text-neutral-500 text-[10px] uppercase block">Assigned Tool</span>
                      <span className="text-[#8B6608] font-semibold">{task.tool}</span>
                      <span className="text-neutral-500 text-[10px] block mt-0.5">
                        {isReal
                          ? 'Real deterministic engine (backend evaluated)'
                          : isAi
                          ? 'AI deliverable synthesis'
                          : 'Safe demo simulation container'}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-white border border-neutral-200">
                      <span className="text-neutral-500 text-[10px] uppercase block">Expected Deliverable</span>
                      <span className="text-neutral-900 font-semibold">{task.expectedArtifact}</span>
                    </div>
                  </div>

                  {task.reasoning && (
                    <div
                      className={`p-3.5 rounded-xl border transition-all space-y-1 bg-white ${
                        safeSpeechState.activeId === `resp-task-${task.id}`
                          ? 'border-[#C89B2B] ring-1 ring-[#C89B2B]/30'
                          : 'border-neutral-200'
                      }`}
                    >
                      <span className="text-[11px] font-mono text-[#8B6608] uppercase flex items-center gap-1.5 font-semibold">
                        <Terminal className="w-3.5 h-3.5" />
                        Agent Cognitive Reasoning &amp; Execution Trace
                      </span>
                      <p className="text-xs text-neutral-800 leading-relaxed font-sans">
                        {task.reasoning}
                      </p>
                      <ResponseActionBar
                        responseId={`resp-task-${task.id}`}
                        missionId={mission.id}
                        label={`Step #${idx + 1}: ${task.title}`}
                        textToCopy={`${task.title}\nTool: ${task.tool} (${task.toolType})\n\n${task.reasoning}`}
                        textToSpeak={`Step ${idx + 1}, ${task.title}. ${task.reasoning}`}
                        currentRating={mission.responseFeedback?.[`resp-task-${task.id}`]?.rating}
                        onRate={onRateResponse}
                        speechState={safeSpeechState}
                        onSpeak={onSpeak}
                        onPauseSpeech={onPauseSpeech}
                        onResumeSpeech={onResumeSpeech}
                        onStopSpeech={onStopSpeech}
                        onReplaySpeech={onReplaySpeech}
                      />
                    </div>
                  )}

                  {task.outputArtifact && onSelectArtifact && (
                    <div className="flex items-center justify-between p-3 rounded-lg bg-white border border-neutral-200">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileCode className="w-4 h-4 text-[#B48418] shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-mono text-neutral-950 font-semibold truncate">
                            {task.outputArtifact.name}
                          </div>
                          <div className="text-[10px] font-mono text-neutral-500">
                            Format: {task.outputArtifact.format.toUpperCase()} •{' '}
                            {task.outputArtifact.isRealExecution
                              ? 'REAL VERIFIED'
                              : task.simulated
                              ? 'SIMULATED DRAFT'
                              : 'AI DELIVERABLE'}
                            {task.outputArtifact.validated ? ' • VALIDATED' : ''}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectArtifact(task.outputArtifact!)}
                        className="px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Inspect Deliverable</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
