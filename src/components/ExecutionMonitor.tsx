import React, { useState, useEffect, useRef } from 'react';
import {
  Cpu,
  CheckCircle2,
  Terminal,
  ShieldCheck,
  FileCode,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Calculator,
  AlertCircle,
  ShieldAlert,
  RefreshCw,
  SkipForward,
  Layers,
  Brain,
  MessageSquareMore,
  Volume2,
  Pause,
  Play,
  Square,
  Clock,
  Zap,
  Globe,
  ExternalLink,
  Send,
  Wand2,
  Eye,
  Download,
  Paperclip,
  FileText,
  Image as ImageIcon,
  Copy,
  Check,
  Monitor,
  Tablet,
  Smartphone,
  Package,
  Palette,
  BadgeDollarSign,
  HelpCircle,
  ThumbsUp,
  ThumbsDown,
  MapPin,
  Compass,
  Lightbulb,
  ListChecks,
} from 'lucide-react';
import {
  Mission,
  Artifact,
  PhoenixStage,
  ResponseFeedbackRating,
} from '../types/agent';
import { SpeechState } from '../utils/speech';
import { ResponseActionBar } from './ResponseActionBar';
import { FRIENDLY_STAGE_LABELS, TECHNICAL_STAGE_LABELS } from '../config/brand';
import {
  evaluateMissionCelebration,
  isResolvedSitePublisherTask,
  shouldCelebrateStep,
} from '../utils/celebration';
import { getWebsitePrototypeArtifact, hasValidWebsitePrototype } from '../utils/missionStatus';
import { SuccessCelebrationBanner } from './SuccessCelebrationBanner';
import {
  MissionContinuationPanel,
  ONE_CLICK_REFINEMENT_CHIPS,
} from './MissionContinuationPanel';
import { ProofSourcesScorecard } from './ProofSourcesScorecard';
import { GoogleBusinessConnectCard } from './GoogleBusinessConnectCard';
import { UnboxedProse, cleanGroundedProseForDisplay, markdownToCleanPlainText } from './UnboxedProse';
import { downloadFullLaunchBundle } from '../utils/launchBundle';
import { apiFetch, parseApiJson } from '../services/workspaceService';
import { toFriendlyChatError, toFriendlyCustomerError, toFriendlyRecoveryNote } from '../utils/customerMessages';
import { SourceLabel, inferArtifactSourceLabel, inferTaskSourceLabel } from './SourceLabel';
import { AiDisclaimerFooter } from './AiDisclaimerFooter';
import { SubAgentReasoningGraph } from './SubAgentReasoningGraph';
import { loadLocalPrototypeHtml } from '../services/localPersistence';
import {
  buildShareablePrototypeUrl,
  normalizePrototypeAssetsForOrigin,
} from '../../shared/prototypeShare';

interface ExecutionMonitorProps {
  mission: Mission;
  advancedMode?: boolean;
  animationsEnabled?: boolean;
  idToken?: string | null;
  prototypeUrl?: string;
  onSelectArtifact?: (artifact: Artifact) => void;
  onViewReport?: () => void;
  onApproveTask?: (taskId: string) => void;
  onRejectTask?: (taskId: string) => void;
  onRetryFailedTask?: (taskId: string) => void;
  onRetryPlanning?: () => void;
  onContinueWithEstimates?: () => void;
  onFinalizePartialDelivery?: () => void;
  onSubmitClarifications?: (answers: Record<string, string>) => void;
  onProceedWithPlaceholders?: () => void;
  onResumeMission?: () => void;
  onPauseMission?: () => void;
  onCancelMission?: () => void;
  onRerun?: () => void;
  onForkGoal?: () => void;
  onContinueMission?: (
    instruction: string,
    actionMode?: 'continue' | 'improve' | 'add' | 'fix'
  ) => Promise<void> | void;
  onRestoreVersion?: (versionNumber: number) => Promise<void> | void;
  isContinuing?: boolean;
  isLoopRunning?: boolean;
  onRateResponse?: (
    responseId: string,
    rating: ResponseFeedbackRating | null,
    label?: string,
    snippet?: string
  ) => void;
  speechState?: SpeechState;
  onSpeak?: (responseId: string, text: string, label?: string) => void;
  onSpeakSequence?: () => void;
  onPauseSpeech?: () => void;
  onResumeSpeech?: () => void;
  onStopSpeech?: () => void;
  onReplaySpeech?: (responseId: string, text: string, label?: string) => void;
}

const STAGE_ORDER: PhoenixStage[] = [
  'UNDERSTAND',
  'STRATEGISE',
  'EXECUTE',
  'COORDINATE',
  'VERIFY_RECOVER',
  'DELIVER',
];

export const ExecutionMonitor: React.FC<ExecutionMonitorProps> = ({
  mission,
  advancedMode = false,
  animationsEnabled = true,
  idToken = null,
  prototypeUrl,
  onSelectArtifact,
  onViewReport,
  onApproveTask,
  onRejectTask,
  onRetryFailedTask,
  onRetryPlanning,
  onContinueWithEstimates,
  onFinalizePartialDelivery,
  onSubmitClarifications,
  onProceedWithPlaceholders,
  onResumeMission,
  onPauseMission,
  onCancelMission,
  onRerun,
  onForkGoal,
  onContinueMission,
  onRestoreVersion,
  isContinuing = false,
  isLoopRunning = true,
  onRateResponse,
  speechState,
  onSpeak,
  onSpeakSequence,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onReplaySpeech,
}) => {
  const [clarificationInputs, setClarificationInputs] = useState<Record<string, string>>({});
  const [activeQuestionIdx, setActiveQuestionIdx] = useState(0);
  const [liveElapsedMs, setLiveElapsedMs] = useState<number>(() => mission.elapsedMs || 0);
  const [copiedPrototypeLink, setCopiedPrototypeLink] = useState(false);
  const [copiedPlainResponse, setCopiedPlainResponse] = useState(false);
  const [isGoogleConnectOpen, setIsGoogleConnectOpen] = useState(false);
  const [followUpInput, setFollowUpInput] = useState('');
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');

  // Connected inline assistant state
  const [companionInput, setCompanionInput] = useState('');
  const [companionTurns, setCompanionTurns] = useState<
    Array<{ id: string; role: 'user' | 'model'; text: string }>
  >([]);
  const [companionSending, setCompanionSending] = useState(false);
  const [companionError, setCompanionError] = useState<string | null>(null);
  const [failedCompanionPrompt, setFailedCompanionPrompt] = useState<string | null>(null);
  const [selectedLiveArtifactId, setSelectedLiveArtifactId] = useState<string | null>(null);
  const [showRawFiles, setShowRawFiles] = useState<boolean>(advancedMode);
  const approvalGateRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setClarificationInputs({});
    setActiveQuestionIdx(0);
    setCompanionTurns([]);
    setCompanionError(null);
    setFailedCompanionPrompt(null);
    setSelectedLiveArtifactId(null);
  }, [mission.id]);

  useEffect(() => {
    if (advancedMode) {
      setShowRawFiles(true);
    }
  }, [advancedMode]);

  // Auto-focus newest primary deliverable (prefer HTML prototype or latest document)
  useEffect(() => {
    if (!mission.artifacts || mission.artifacts.length === 0) return;
    const stillExists = selectedLiveArtifactId
      ? mission.artifacts.some((a) => a.id === selectedLiveArtifactId)
      : false;
    const newest = mission.artifacts[mission.artifacts.length - 1];
    if (!stillExists) {
      setSelectedLiveArtifactId(newest.id);
    } else if (newest.format === 'html' || newest.name.endsWith('.html')) {
      setSelectedLiveArtifactId(newest.id);
    }
  }, [mission.artifacts.length]);

  useEffect(() => {
    const startEpoch = new Date(mission.startedAt).getTime();
    const isRunning = mission.status === 'planning' || mission.status === 'executing';
    if (!isRunning || Number.isNaN(startEpoch)) {
      setLiveElapsedMs(
        mission.performanceMetrics?.totalDurationMs ||
          mission.elapsedMs ||
          (!Number.isNaN(startEpoch) && mission.endedAt
            ? Math.max(0, new Date(mission.endedAt).getTime() - startEpoch)
            : 0)
      );
      return;
    }

    const tick = () => {
      setLiveElapsedMs(Math.max(0, Date.now() - startEpoch));
    };
    tick();
    const timer = window.setInterval(tick, 100);
    return () => window.clearInterval(timer);
  }, [
    mission.id,
    mission.status,
    mission.startedAt,
    mission.endedAt,
    mission.elapsedMs,
    mission.performanceMetrics?.totalDurationMs,
  ]);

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
  const hasReadableResponses =
    !!mission.understanding ||
    mission.tasks.some((t) => !!t.reasoning) ||
    !!mission.report?.executiveSummary;

  const completedSteps = mission.tasks.filter(
    (t) => t.status === 'completed' || isResolvedSitePublisherTask(t)
  ).length;
  const skippedSteps = mission.tasks.filter(
    (t) => t.status === 'skipped' && !isResolvedSitePublisherTask(t)
  ).length;
  const totalSteps = mission.tasks.length;
  const websitePrototypeArtifact = getWebsitePrototypeArtifact(mission.artifacts);
  const hasReadyPrototype = hasValidWebsitePrototype(mission.artifacts);
  const effectivePrototypeUrl = hasReadyPrototype
    ? prototypeUrl ||
      buildShareablePrototypeUrl(
        mission.id,
        websitePrototypeArtifact?.content || loadLocalPrototypeHtml(mission.id)
      )
    : undefined;

  const handleCopyPrototypeLink = async () => {
    if (!effectivePrototypeUrl) return;
    try {
      await navigator.clipboard.writeText(effectivePrototypeUrl);
      setCopiedPrototypeLink(true);
      setTimeout(() => setCopiedPrototypeLink(false), 2000);
    } catch {
      setCopiedPrototypeLink(false);
    }
  };

  const currentTask = mission.tasks.find((t) => t.id === mission.currentStepId);
  const runningTasks =
    mission.activeStepIds && mission.activeStepIds.length > 0
      ? mission.tasks.filter((t) => mission.activeStepIds!.includes(t.id) && t.status === 'running')
      : mission.tasks.filter((t) => t.status === 'running');
  const awaitingTask = mission.tasks.find((t) => t.status === 'awaiting_approval');
  const awaitingTaskIndex = awaitingTask
    ? mission.tasks.findIndex((t) => t.id === awaitingTask.id)
    : -1;
  const isWebsitePublishGate = Boolean(
    awaitingTask &&
      (awaitingTask.tool === 'site_publisher' ||
        /publish/i.test(awaitingTask.title || '') ||
        /publish/i.test(awaitingTask.approvalActionType || ''))
  );
  const failedTask = mission.tasks.find((t) => t.status === 'failed');

  const isPlanning = mission.status === 'planning';
  const isAwaitingClarification = mission.status === 'awaiting_clarification';
  const isFinished = mission.status === 'completed';
  const isFailed = mission.status === 'failed';
  const isCancelled = mission.status === 'cancelled';
  const isPaused = mission.status === 'paused';
  const isAwaitingApproval = mission.status === 'awaiting_approval' && !!awaitingTask;

  useEffect(() => {
    if (isAwaitingApproval && awaitingTask?.id) {
      const timer = window.setTimeout(() => {
        approvalGateRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 140);
      return () => window.clearTimeout(timer);
    }
  }, [isAwaitingApproval, awaitingTask?.id]);
  const showContinuationPanel =
    !isPlanning &&
    !isAwaitingClarification &&
    !isAwaitingApproval &&
    (isFinished || isFailed || isPaused || isCancelled);

  const realTasks = mission.tasks.filter((t) => t.toolType === 'REAL');
  const aiTasks = mission.tasks.filter((t) => t.toolType === 'LLM_REASONING');
  const simulatedTasks = mission.tasks.filter(
    (t) => !isResolvedSitePublisherTask(t) && (t.toolType === 'SIMULATED' || t.simulated)
  );
  const approvalTasks = mission.tasks.filter((t) => t.requiresApproval);
  const failedTasks = mission.tasks.filter((t) => t.status === 'failed');

  const activeStage: PhoenixStage =
    mission.currentStage ||
    currentTask?.stage ||
    (isPlanning ? 'UNDERSTAND' : isFinished ? 'DELIVER' : isFailed ? 'VERIFY_RECOVER' : 'EXECUTE');
  const activeStageIndex = STAGE_ORDER.indexOf(activeStage);
  const stageLabels = advancedMode ? TECHNICAL_STAGE_LABELS : FRIENDLY_STAGE_LABELS;

  const questions =
    mission.understanding?.clarifyingQuestions && mission.understanding.clarifyingQuestions.length > 0
      ? mission.understanding.clarifyingQuestions
      : mission.understanding?.missingInformation || [];
  const safeQuestionIdx = Math.min(activeQuestionIdx, Math.max(0, questions.length - 1));
  const currentQuestion = questions[safeQuestionIdx] || '';

  const celebrationDecision = evaluateMissionCelebration(mission);
  const isDemoExample = Boolean(
    mission.understanding?.isDemoExample || mission.report?.isDemoExample
  );
  const demoExampleLabel =
    mission.understanding?.exampleLabel || mission.report?.exampleLabel || 'Illustrative example';

  const activeLiveArtifact =
    mission.artifacts.find((a) => a.id === selectedLiveArtifactId) ||
    websitePrototypeArtifact ||
    mission.artifacts[mission.artifacts.length - 1] ||
    null;

  const handleDownloadLiveArtifact = (art: Artifact) => {
    const mime =
      art.format === 'html' || art.name.endsWith('.html')
        ? 'text/html'
        : art.format === 'json' || art.name.endsWith('.json')
        ? 'application/json'
        : 'text/plain';
    const blob = new Blob([art.content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = art.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const radius = 50;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (mission.progress / 100) * circumference;

  const sendCompanionQuestion = async (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed || companionSending) return;
    setCompanionError(null);
    setFailedCompanionPrompt(null);
    setCompanionSending(true);
    setCompanionInput('');

    const userId = `cmp-u-${Date.now()}`;
    setCompanionTurns((prev) => [...prev, { id: userId, role: 'user', text: trimmed }]);

    try {
      const done = mission.tasks.filter((t) => t.status === 'completed').length;
      const recentCompanionNotes = companionTurns
        .slice(-4)
        .map((t) => `${t.role === 'user' ? 'User' : 'PHOENIX'}: ${t.text}`)
        .join('\n');
      const contextStr = [
        `Project: ${mission.title}`,
        `Goal: ${mission.goal}`,
        `Status: ${mission.status} (${done}/${mission.tasks.length} steps finished, v${mission.currentVersion || 1})`,
        currentTask ? `Current step: ${currentTask.title}` : '',
        mission.understanding?.intendedOutcome
          ? `Outcome: ${mission.understanding.intendedOutcome}`
          : '',
        recentCompanionNotes ? `Recent inline Q&A:\n${recentCompanionNotes}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const res = await apiFetch(
        '/api/chat',
        {
          method: 'POST',
          body: JSON.stringify({
            message: trimmed,
            model: 'gemini-3.5-flash-lite',
            systemPreset: 'strategist',
            useSearchGrounding: false,
            missionContext: contextStr,
            activeMissionId: mission.id,
            ephemeral: true,
          }),
        },
        idToken
      );
      const data = await parseApiJson<any>(res);
      if (!res.ok) {
        setCompanionError(toFriendlyChatError(data?.error));
        setFailedCompanionPrompt(trimmed);
        setCompanionTurns((prev) => prev.filter((t) => t.id !== userId));
        setCompanionInput(trimmed);
        return;
      }
      setCompanionTurns((prev) => [
        ...prev,
        { id: `cmp-m-${Date.now()}`, role: 'model', text: data.reply || 'Done.' },
      ]);
    } catch (err: any) {
      setCompanionError(toFriendlyChatError(err?.message));
      setFailedCompanionPrompt(trimmed);
      setCompanionTurns((prev) => prev.filter((t) => t.id !== userId));
      setCompanionInput(trimmed);
    } finally {
      setCompanionSending(false);
    }
  };

  const handleCompanionAsk = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await sendCompanionQuestion(companionInput);
  };

  // Assemble clean open prose from completed markdown deliverables + live streaming chunks
  const completedMarkdownDocs = mission.artifacts.filter((a) => {
    const lowerName = (a.name || '').toLowerCase();
    const isCodeOrData =
      a.format === 'html' ||
      a.format === 'json' ||
      a.format === 'csv' ||
      a.format === 'image' ||
      lowerName.endsWith('.html') ||
      lowerName.endsWith('.json') ||
      lowerName.endsWith('.csv');
    if (isCodeOrData || !a.content?.trim()) return false;
    return true;
  });

  // Order primary deliverables first (blueprint/business idea/launch plan/guide/cost before auxiliary helper notes)
  const orderedDocs = [...completedMarkdownDocs].sort((a, b) => {
    const score = (name: string) => {
      const n = name.toLowerCase();
      if (/business_blueprint|business_idea|launch_focus|step_by_step/.test(n)) return 0;
      if (/cost_estimates|pricing|budget/.test(n)) return 1;
      if (/market|competitor|research|web_search/.test(n)) return 2;
      if (/country_indicators|exchange_rates/.test(n)) return 3;
      return 2;
    };
    return score(a.name) - score(b.name);
  });

  const completedMarkdownSections = orderedDocs
    .filter((art) => {
      // Avoid dumping raw reference sheets when rich primary deliverables already exist
      const isAuxiliaryRef = /country_indicators\.md|exchange_rates\.md/i.test(art.name);
      return !(isAuxiliaryRef && orderedDocs.length > 1);
    })
    .map((art) => art.content.trim());

  const activeStreamingChunks = runningTasks
    .map((rt) => (rt.streamedContent || '').trim())
    .filter(Boolean);

  const combinedLiveMarkdown = [
    ...completedMarkdownSections,
    ...activeStreamingChunks,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  const fallbackReasoningText =
    !combinedLiveMarkdown && (mission.report?.executiveSummary || mission.tasks.some((t) => t.reasoning))
      ? [
          mission.report?.executiveSummary || '',
          ...mission.tasks
            .filter((t) => t.status === 'completed' && t.reasoning)
            .map((t) => `## ${t.title}\n${t.reasoning}`),
        ]
          .filter(Boolean)
          .join('\n\n')
      : '';

  const rawOpenStreamMarkdown = combinedLiveMarkdown || fallbackReasoningText;
  const openStreamMarkdown = cleanGroundedProseForDisplay(rawOpenStreamMarkdown, {
    stripUrls: true,
    stripSourceSections: true,
  });
  const hasVerifiedGrounding =
    (mission.groundingSources?.length || 0) > 0 ||
    mission.tasks.some(
      (t) =>
        (t.tool || '').toLowerCase() === 'web_search' &&
        t.status === 'completed' &&
        !t.toolOutput?.isFallback &&
        t.toolOutput?.ok === true
    );
  const plainResponseText = markdownToCleanPlainText(
    openStreamMarkdown || mission.understanding?.intendedOutcome || mission.goal
  );
  const streamResponseId = `resp-stream-${mission.id}`;
  const isStreamSpeaking =
    safeSpeechState.activeId === streamResponseId && safeSpeechState.status === 'playing';
  const isStreamPaused =
    safeSpeechState.activeId === streamResponseId && safeSpeechState.status === 'paused';
  const isActivelyStreaming =
    isPlanning ||
    (mission.status === 'executing' && isLoopRunning);

  const handleCopyPlainResponse = async () => {
    if (!plainResponseText) return;
    try {
      await navigator.clipboard.writeText(plainResponseText);
      setCopiedPlainResponse(true);
      setTimeout(() => setCopiedPlainResponse(false), 2200);
    } catch {
      setCopiedPlainResponse(false);
    }
  };

  // =========================================================================
  // EVERYDAY CLEAN UNBOXED STREAMING RESPONSE VIEW
  // =========================================================================
  if (!advancedMode) {
    const hasWebsiteArt = Boolean(websitePrototypeArtifact);
    const hasBudgetArt = mission.artifacts.some((a) =>
      /cost_estimates|financial_model|budget/i.test(a.name)
    );
    const hasLaunchPlanArt =
      mission.artifacts.some((a) => /business_blueprint|launch_focus_plan/i.test(a.name)) ||
      Boolean(mission.selectedFocuses?.includes('launch_plan'));
    const hasStepGuideArt =
      mission.artifacts.some((a) => /step_by_step_guide/i.test(a.name)) ||
      Boolean(mission.selectedFocuses?.includes('step_guide'));

    const nextStepButtons: Array<{
      id: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      instruction: string;
    }> = [];
    if (!hasWebsiteArt) {
      nextStepButtons.push({
        id: 'stream-next-website',
        label: 'Build a Website',
        icon: Globe,
        instruction:
          'Build a clean, responsive starter website prototype for this business using the existing mission context and details.',
      });
    }
    if (!hasBudgetArt) {
      nextStepButtons.push({
        id: 'stream-next-budget',
        label: 'Startup Budget',
        icon: Calculator,
        instruction:
          'Estimate a realistic startup budget, pricing tiers, and monthly break-even targets in local currency.',
      });
    }
    if (!hasLaunchPlanArt) {
      nextStepButtons.push({
        id: 'stream-next-plan',
        label: 'Launch Plan & Focus',
        icon: Compass,
        instruction:
          'Show me where to focus first with a practical, prioritized 30-day launch plan tailored to this idea.',
      });
    }
    if (!hasStepGuideArt) {
      nextStepButtons.push({
        id: 'stream-next-guide',
        label: 'Coach Me Step-by-Step',
        icon: ListChecks,
        instruction:
          'Coach me step-by-step with an easy beginner-friendly week-by-week checklist based on what we built.',
      });
    }
    if (hasWebsiteArt && !mission.selectedFocuses?.includes('business_idea')) {
      nextStepButtons.push({
        id: 'stream-next-idea',
        label: 'Refine Offer & Customers',
        icon: Lightbulb,
        instruction:
          'Develop a focused business idea brief, ideal customer profile, and core offer complementing this website.',
      });
    }

    const activeStepLabel =
      mission.liveStreamStepTitle ||
      runningTasks[0]?.title ||
      currentTask?.title ||
      (isPlanning ? 'Understanding your request...' : 'Working on your response...');

    return (
      <div className="max-w-3xl mx-auto py-2 sm:py-4 space-y-6">
        <GoogleBusinessConnectCard
          isOpen={isGoogleConnectOpen}
          onClose={() => setIsGoogleConnectOpen(false)}
          idToken={idToken}
          initialValues={{
            businessName: mission.businessProfile?.businessName,
            businessType: mission.businessProfile?.businessType,
            websiteUrl: effectivePrototypeUrl,
          }}
        />

        {/* 1. Open User Prompt Header */}
        <header className="space-y-2 pb-4 border-b border-neutral-200/80">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
            <span className="font-medium text-neutral-600">Your request</span>
            <div className="flex items-center gap-3">
              {isActivelyStreaming && onPauseMission && (
                <button
                  type="button"
                  onClick={onPauseMission}
                  className="text-xs font-medium text-neutral-600 hover:text-neutral-950 cursor-pointer"
                >
                  Pause
                </button>
              )}
              {(isActivelyStreaming || isPaused) && onCancelMission && (
                <button
                  type="button"
                  onClick={onCancelMission}
                  className="text-xs font-medium text-rose-700 hover:text-rose-900 cursor-pointer"
                >
                  Stop
                </button>
              )}
              {isFinished && onRerun && (
                <button
                  type="button"
                  onClick={onRerun}
                  className="text-xs font-medium text-neutral-600 hover:text-neutral-950 inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Run again</span>
                </button>
              )}
            </div>
          </div>

          <h1 className="font-editorial text-lg sm:text-xl font-semibold text-neutral-950 leading-snug">
            {mission.goal}
          </h1>

          {mission.attachments && mission.attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600 pt-0.5">
              <Paperclip className="w-3.5 h-3.5 text-[#B48418]" />
              <span>Attached: {mission.attachments.map((a) => a.name).join(', ')}</span>
            </div>
          )}
        </header>

        {/* 2. Subtle Live Status Indicator While Streaming */}
        {isActivelyStreaming && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#8B6608] font-medium"
          >
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-[#B48418] animate-pulse shrink-0" />
              <span>{activeStepLabel}</span>
            </div>
            {totalSteps > 0 && (
              <span className="text-xs text-neutral-500 tabular-nums font-normal">
                Step {Math.min(totalSteps, completedSteps + 1)} of {totalSteps}
              </span>
            )}
          </div>
        )}

        {/* Real-Time Sub-Agent Reasoning Graph Telemetry */}
        {mission.tasks.length > 0 && (
          <SubAgentReasoningGraph
            mission={mission}
            animationsEnabled={animationsEnabled}
            onSelectArtifact={onSelectArtifact}
            compact
            defaultOpen
          />
        )}

        {/* Paused Checkpoint Resume */}
        {(mission.status === 'paused' || (mission.status === 'executing' && !isLoopRunning)) && (
          <div className="py-3 flex flex-wrap items-center justify-between gap-3 border-y border-neutral-200/80">
            <span className="text-sm text-neutral-700">
              Paused safely with {completedSteps} of {totalSteps} step(s) saved.
            </span>
            {(onContinueWithEstimates || onResumeMission) && (
              <button
                type="button"
                onClick={onContinueWithEstimates || onResumeMission}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current text-[#D4AF37]" />
                <span>Continue</span>
              </button>
            )}
          </div>
        )}

        {/* Clarification Flow (Only when genuinely paused for missing user details) */}
        {isAwaitingClarification && questions.length > 0 && (
          <div className="space-y-4 py-2">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#8B6608]">
                Quick question {safeQuestionIdx + 1} of {questions.length}
              </div>
              <p className="text-base font-medium text-neutral-950 leading-snug">
                {currentQuestion}
              </p>
            </div>
            <input
              id="phoenix-single-clarification"
              type="text"
              value={clarificationInputs[currentQuestion] || ''}
              onChange={(e) =>
                setClarificationInputs((prev) => ({
                  ...prev,
                  [currentQuestion]: e.target.value,
                }))
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  if (safeQuestionIdx < questions.length - 1) {
                    setActiveQuestionIdx((i) => i + 1);
                  } else if (onSubmitClarifications) {
                    onSubmitClarifications(clarificationInputs);
                  }
                }
              }}
              placeholder="Type your answer here..."
              className="w-full rounded-xl bg-white border border-neutral-300 focus:border-[#B48418] px-3.5 py-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none"
            />
            <div className="flex flex-wrap items-center gap-2.5">
              {safeQuestionIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setActiveQuestionIdx((i) => i + 1)}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Next question
                </button>
              ) : (
                onSubmitClarifications && (
                  <button
                    type="button"
                    onClick={() => onSubmitClarifications(clarificationInputs)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer"
                  >
                    Continue &amp; Build
                  </button>
                )
              )}
              {onProceedWithPlaceholders && (
                <button
                  type="button"
                  onClick={onProceedWithPlaceholders}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs text-neutral-700 cursor-pointer"
                >
                  Use starter placeholders instead
                </button>
              )}
            </div>
          </div>
        )}

        {/* Failure Recovery Inline Note */}
        {isFailed && (
          <div className="py-4 border-y border-neutral-200 space-y-3">
            <h2 className="font-editorial text-lg font-bold text-neutral-950">
              We paused safely — ready to keep moving
            </h2>
            <p className="text-sm text-neutral-700 leading-relaxed">
              {failedTask
                ? toFriendlyCustomerError(failedTask.error, failedTask.tool)
                : 'A step could not finish on its own, and your completed work has been saved.'}
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              {onContinueWithEstimates && (
                <button
                  type="button"
                  onClick={onContinueWithEstimates}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer"
                >
                  Continue with estimates
                </button>
              )}
              {failedTask && onRetryFailedTask && (
                <button
                  type="button"
                  onClick={() => onRetryFailedTask(failedTask.id)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 cursor-pointer"
                >
                  Try This Step Again
                </button>
              )}
              {!failedTask && mission.tasks.length === 0 && onRetryPlanning && (
                <button
                  type="button"
                  onClick={onRetryPlanning}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 cursor-pointer"
                >
                  Try Planning Again
                </button>
              )}
            </div>
          </div>
        )}

        {/* 3. Open, Unboxed Streamed Response Directly on Screen */}
        <article
          data-testid="live-unboxed-response"
          aria-live="polite"
          className="space-y-4"
        >
          {hasVerifiedGrounding && openStreamMarkdown && (
            <div>
              <SourceLabel kind="Verified information" surface="light" compact />
            </div>
          )}
          <UnboxedProse
            content={openStreamMarkdown}
            isStreaming={isActivelyStreaming}
          />
        </article>

        {/* 4. Interactive Website Preview (Only shown inline if a website prototype exists) */}
        {hasReadyPrototype && websitePrototypeArtifact && (
          <section className="pt-4 border-t border-neutral-200/80 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-editorial text-lg font-bold text-neutral-950">
                  Your Starter Website Preview
                </h2>
                {effectivePrototypeUrl && (
                  <a
                    href={effectivePrototypeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-[#8B6608] hover:text-neutral-950 underline underline-offset-2 inline-flex items-center gap-1"
                  >
                    <span>{effectivePrototypeUrl}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {effectivePrototypeUrl && (
                  <>
                    <a
                      href={effectivePrototypeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#DFBE4C]" />
                      <span>Open Preview</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyPrototypeLink()}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {copiedPrototypeLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedPrototypeLink ? 'Link Copied' : 'Copy Link'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['desktop', 'tablet', 'mobile'] as const).map((vp) => (
                <button
                  key={vp}
                  type="button"
                  onClick={() => setPreviewViewport(vp)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    previewViewport === vp
                      ? 'bg-neutral-950 text-white'
                      : 'text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100'
                  }`}
                >
                  {vp === 'desktop' ? (
                    <Monitor className="w-3.5 h-3.5" />
                  ) : vp === 'tablet' ? (
                    <Tablet className="w-3.5 h-3.5" />
                  ) : (
                    <Smartphone className="w-3.5 h-3.5" />
                  )}
                  <span className="capitalize">{vp}</span>
                </button>
              ))}
            </div>

            <div className="overflow-x-auto flex justify-center py-1">
              <div
                className={`bg-white border border-neutral-200 rounded-xl overflow-hidden transition-all duration-200 ${
                  previewViewport === 'mobile'
                    ? 'w-[375px] max-w-full'
                    : previewViewport === 'tablet'
                    ? 'w-[768px] max-w-full'
                    : 'w-full'
                }`}
              >
                <iframe
                  title={`Live preview of ${websitePrototypeArtifact.name}`}
                  srcDoc={normalizePrototypeAssetsForOrigin(
                    websitePrototypeArtifact.content,
                    typeof window !== 'undefined' ? window.location.origin : ''
                  )}
                  sandbox="allow-scripts"
                  className="w-full h-[380px] bg-white border-0"
                />
              </div>
            </div>

            {showContinuationPanel && onContinueMission && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {ONE_CLICK_REFINEMENT_CHIPS.map((chip) => (
                  <button
                    key={`unboxed-chip-${chip.id}`}
                    type="button"
                    disabled={isContinuing}
                    onClick={() => void onContinueMission(chip.prompt, chip.mode)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <span>{chip.label}</span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Clickable Source Titles (Compact Footer) */}
        {mission.groundingSources && mission.groundingSources.length > 0 && (
          <div className="pt-2 space-y-1.5 text-xs text-neutral-600">
            <div className="font-medium text-neutral-700">Sources:</div>
            <div className="flex flex-wrap gap-x-4 gap-y-1.5">
              {mission.groundingSources.map((src, idx) => (
                <a
                  key={`${src.uri}-${idx}`}
                  href={src.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#8B6608] hover:text-neutral-950 underline underline-offset-2 inline-flex items-center gap-1"
                >
                  <span className="truncate max-w-[240px]">
                    {src.title && !/^https?:\/\//i.test(src.title.trim()) ? src.title : 'Source'}
                  </span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ))}
            </div>
          </div>
        )}

        {/* 5. Simple Bottom Action Bar: Listen, Copy, React + Next Steps */}
        {(plainResponseText || isFinished || showContinuationPanel) && (
          <div
            data-testid="bottom-response-action-bar"
            className="pt-4 border-t border-neutral-200 space-y-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              {/* Listen (Play / Pause / Resume / Stop) */}
              {!safeSpeechState.supported ? (
                <button
                  type="button"
                  disabled
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-200 text-neutral-400 text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-not-allowed whitespace-nowrap"
                >
                  <Volume2 className="w-4 h-4" />
                  <span>Listen</span>
                </button>
              ) : isStreamSpeaking ? (
                <>
                  <button
                    type="button"
                    onClick={() => onPauseSpeech?.()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-50 border border-[#C89B2B] text-[#8B6608] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Pause className="w-4 h-4" />
                    <span>Pause</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStopSpeech?.()}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </button>
                </>
              ) : isStreamPaused ? (
                <>
                  <button
                    type="button"
                    onClick={() => onResumeSpeech?.()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-50 border border-[#C89B2B] text-[#8B6608] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4" />
                    <span>Resume</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onStopSpeech?.()}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="stream-listen-btn"
                  disabled={!plainResponseText || isActivelyStreaming}
                  onClick={() => {
                    if (isActivelyStreaming) return;
                    onSpeak?.(streamResponseId, plainResponseText, mission.title);
                  }}
                  title={isActivelyStreaming ? 'Wait until the full response finishes' : 'Listen to full response'}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-900 text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Volume2 className="w-4 h-4 text-[#B48418]" />
                  <span>{isActivelyStreaming ? 'Finishing...' : 'Listen'}</span>
                </button>
              )}

              {/* Copy Plain Text */}
              <button
                type="button"
                data-testid="stream-copy-btn"
                disabled={!plainResponseText}
                onClick={() => void handleCopyPlainResponse()}
                className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors ${
                  copiedPlainResponse
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-900'
                }`}
              >
                {copiedPlainResponse ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-700" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-neutral-600" />
                    <span>Copy</span>
                  </>
                )}
              </button>

              {/* Simple Reaction Buttons */}
              {onRateResponse && (
                <div className="flex items-center gap-1.5" role="group" aria-label="Rate this response">
                  <button
                    type="button"
                    onClick={() =>
                      onRateResponse(
                        streamResponseId,
                        mission.responseFeedback?.[streamResponseId]?.rating === 'up' ? null : 'up',
                        mission.title,
                        plainResponseText.slice(0, 140)
                      )
                    }
                    aria-pressed={mission.responseFeedback?.[streamResponseId]?.rating === 'up'}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      mission.responseFeedback?.[streamResponseId]?.rating === 'up'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-700'
                    }`}
                    title="Helpful"
                  >
                    <ThumbsUp className="w-4 h-4" />
                    <span>Helpful</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onRateResponse(
                        streamResponseId,
                        mission.responseFeedback?.[streamResponseId]?.rating === 'down' ? null : 'down',
                        mission.title,
                        plainResponseText.slice(0, 140)
                      )
                    }
                    aria-pressed={mission.responseFeedback?.[streamResponseId]?.rating === 'down'}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                      mission.responseFeedback?.[streamResponseId]?.rating === 'down'
                        ? 'bg-rose-50 border-rose-300 text-rose-700'
                        : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-700'
                    }`}
                    title="Needs work"
                  >
                    <ThumbsDown className="w-4 h-4" />
                  </button>
                </div>
              )}

              {mission.artifacts.length > 0 && (
                <button
                  type="button"
                  onClick={() => downloadFullLaunchBundle(mission, mission.report, effectivePrototypeUrl)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-900 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ml-auto"
                >
                  <Package className="w-4 h-4 text-[#B48418]" />
                  <span>Download Bundle (.zip)</span>
                </button>
              )}
            </div>

            {/* Contextual Next-Step Actions + Inline Follow-Up */}
            {showContinuationPanel && onContinueMission && (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {nextStepButtons.map((btn) => {
                    const Icon = btn.icon;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        disabled={isContinuing}
                        onClick={() => void onContinueMission(btn.instruction, 'add')}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                      >
                        <Icon className="w-3.5 h-3.5 text-[#B48418]" />
                        <span>{btn.label}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setIsGoogleConnectOpen(true)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <MapPin className="w-3.5 h-3.5 text-[#B48418]" />
                    <span>Get on Google Maps</span>
                  </button>

                  {onForkGoal && (
                    <button
                      type="button"
                      onClick={onForkGoal}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium text-neutral-600 hover:text-neutral-950 cursor-pointer whitespace-nowrap"
                    >
                      New Mission
                    </button>
                  )}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const text = followUpInput.trim();
                    if (!text || isContinuing) return;
                    setFollowUpInput('');
                    void onContinueMission(text, 'improve');
                  }}
                  className="flex flex-col sm:flex-row gap-2"
                >
                  <input
                    type="text"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    disabled={isContinuing}
                    placeholder="Ask a follow-up or tell PHOENIX what to adjust..."
                    className="flex-1 min-h-[44px] rounded-xl bg-white border border-neutral-300 focus:border-[#B48418] px-3.5 py-2 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!followUpInput.trim() || isContinuing}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <span>{isContinuing ? 'Updating...' : 'Send'}</span>
                    <ArrowRight className="w-4 h-4 text-[#DFBE4C]" />
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* Inline Approval Gate at Bottom of Live Feed (Auto-scrolls into view) */}
        {isAwaitingApproval && awaitingTask && (
          <div
            ref={approvalGateRef}
            data-testid="approval-gate-card"
            className="p-4 sm:p-5 rounded-2xl bg-amber-50/90 border-2 border-[#C89B2B] shadow-sm space-y-3"
          >
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#8B6608]">
                {isWebsitePublishGate ? 'Ready to finalize your preview?' : 'Quick review before finishing'}
              </div>
              <h2 className="font-editorial text-lg font-bold text-neutral-950">
                {awaitingTask.title}
              </h2>
              <p className="text-sm text-neutral-700 leading-relaxed max-w-[68ch]">
                {awaitingTask.approvalReason ||
                  'Your starter website preview is ready locally. Confirm to finalize your private preview link, or skip publishing for now.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              {onApproveTask && (
                <button
                  type="button"
                  onClick={() => onApproveTask(awaitingTask.id)}
                  className="min-h-[44px] px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />
                  <span>
                    {isWebsitePublishGate || awaitingTask.simulated
                      ? 'Approve & Finalize Preview'
                      : 'Approve & Continue'}
                  </span>
                </button>
              )}
              {onRejectTask && (
                <button
                  type="button"
                  onClick={() => onRejectTask(awaitingTask.id)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs sm:text-sm font-medium text-neutral-800 cursor-pointer"
                >
                  {isWebsitePublishGate ? 'Skip Publishing' : 'Skip This Step'}
                </button>
              )}
            </div>
          </div>
        )}

        <AiDisclaimerFooter className="pt-2 px-2" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 6-Stage Progress Strip */}
      <div className="bg-white border border-neutral-200 p-3.5 sm:p-4 rounded-2xl overflow-x-auto shadow-xs">
        <div className="flex items-center justify-between gap-2 min-w-[660px]">
          {STAGE_ORDER.map((stgId, idx) => {
            const isPast = isFinished || idx < activeStageIndex;
            const isActive = !isFinished && idx === activeStageIndex;
            const isStageError = isFailed && stgId === 'VERIFY_RECOVER';

            return (
              <div
                key={stgId}
                className={`flex-1 flex items-center gap-2 px-3 py-2 rounded-xl border text-xs transition-all ${
                  isStageError
                    ? 'bg-rose-50 border-rose-300 text-rose-800 font-semibold'
                    : isActive
                    ? 'bg-amber-50 border-[#C89B2B] text-[#8B6608] font-semibold'
                    : isPast
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-medium'
                    : 'bg-neutral-50 border-neutral-200 text-neutral-500'
                }`}
              >
                <span className="truncate">{stageLabels[stgId]}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Progress Banner */}
      <div className="bg-white border border-neutral-200 p-5 sm:p-7 rounded-2xl relative overflow-hidden shadow-xs">
        <div className="relative flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="space-y-2.5 flex-1 text-center md:text-left min-w-0">
            <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 text-xs text-[#8B6608] font-medium">
              <span>{stageLabels[activeStage]}</span>
              <span className="text-neutral-300">·</span>
              <span className="inline-flex items-center gap-1 text-neutral-600 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-[#B48418]" />
                {(liveElapsedMs / 1000).toFixed(1)}s
              </span>
              {mission.currentVersion && mission.currentVersion > 1 && (
                <>
                  <span className="text-neutral-300">·</span>
                  <span className="px-2 py-0.5 rounded bg-neutral-100 border border-neutral-200 text-neutral-800 font-mono text-[11px] tabular-nums">
                    v{mission.currentVersion}
                  </span>
                </>
              )}
              {isDemoExample && (
                <>
                  <span className="text-neutral-300">·</span>
                  <span className="px-2 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/40 text-[#8B6608] font-semibold text-[11px]">
                    {demoExampleLabel}
                  </span>
                </>
              )}
              {advancedMode && (
                <>
                  <span className="text-neutral-300">·</span>
                  <span className="font-mono text-neutral-700">{mission.persona}</span>
                </>
              )}
            </div>

            <h2 className="font-editorial text-xl sm:text-2xl font-bold text-neutral-950 tracking-tight">
              {mission.title}
            </h2>
            <p className="text-xs sm:text-sm text-neutral-600 font-sans max-w-2xl leading-relaxed">
              {mission.understanding?.intendedOutcome || mission.goal}
            </p>
            {isDemoExample && (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-amber-50 border border-[#C89B2B]/35 text-xs text-neutral-800">
                <Sparkles className="w-3.5 h-3.5 text-[#B48418] shrink-0" />
                <span>
                  <strong>{demoExampleLabel}:</strong> Built with sample business figures, computed unit math, and a live interactive starter website.
                </span>
              </div>
            )}
            {mission.attachments && mission.attachments.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] text-neutral-500 inline-flex items-center gap-1">
                  <Paperclip className="w-3.5 h-3.5 text-[#B48418]" />
                  <span>Attached:</span>
                </span>
                {mission.attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-neutral-50 border border-neutral-200 text-xs text-neutral-800"
                  >
                    {att.kind === 'image' ? (
                      <ImageIcon className="w-3 h-3 text-[#B48418] shrink-0" />
                    ) : (
                      <FileText className="w-3 h-3 text-[#B48418] shrink-0" />
                    )}
                    <span className="truncate max-w-[160px]">{att.name}</span>
                    <SourceLabel kind="User-provided information" surface="light" compact />
                  </span>
                ))}
              </div>
            )}

            {/* Progress Bar */}
            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs tabular-nums">
                <span className="text-neutral-600">
                  {isPlanning ? (
                    'Understanding your goal and planning the steps...'
                  ) : (
                    <>
                      <span className="text-neutral-950 font-semibold">{completedSteps}</span> of{' '}
                      {totalSteps} step{totalSteps === 1 ? '' : 's'} done
                      {skippedSteps > 0 ? ` (${skippedSteps} skipped)` : ''}
                    </>
                  )}
                </span>
                <span className="text-[#8B6608] font-semibold font-mono">
                  {isFinished ? '100% Completed' : `${Math.round(mission.progress)}%`}
                </span>
              </div>
              <div className="w-full h-2.5 bg-neutral-100 rounded-full overflow-hidden p-0.5 border border-neutral-200">
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out ${
                    isFailed
                      ? 'bg-rose-500'
                      : isAwaitingApproval
                      ? 'bg-[#C89B2B]'
                      : isFinished
                      ? 'bg-emerald-600'
                      : 'bg-gradient-to-r from-[#DFBE4C] via-[#C89B2B] to-neutral-900'
                  }`}
                  style={{ width: `${mission.progress}%` }}
                />
              </div>
            </div>
          </div>

          {/* Right Circular Progress */}
          <div className="relative flex flex-col items-center justify-center shrink-0">
            <div className="relative w-32 h-32 flex items-center justify-center">
              <svg className="w-full h-full transform -rotate-90" viewBox="0 0 128 128">
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  stroke="#E5E7EB"
                  strokeWidth="8"
                  fill="transparent"
                />
                <circle
                  cx="64"
                  cy="64"
                  r={radius}
                  stroke={
                    isFailed
                      ? '#E11D48'
                      : isAwaitingApproval
                      ? '#C89B2B'
                      : isFinished
                      ? '#059669'
                      : 'url(#phoenixGoldGradLight)'
                  }
                  strokeWidth="8"
                  strokeDasharray={circumference}
                  strokeDashoffset={strokeDashoffset}
                  strokeLinecap="round"
                  fill="transparent"
                  className="transition-all duration-300 ease-out"
                />
                <defs>
                  <linearGradient id="phoenixGoldGradLight" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#DFBE4C" />
                    <stop offset="60%" stopColor="#B48418" />
                    <stop offset="100%" stopColor="#0A0A0A" />
                  </linearGradient>
                </defs>
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-xl font-bold text-neutral-950 tabular-nums">
                  {Math.round(mission.progress)}%
                </span>
                <span className={`text-[11px] font-semibold ${isFinished ? 'text-emerald-700' : 'text-[#8B6608]'}`}>
                  {isPlanning
                    ? 'Planning'
                    : isAwaitingClarification
                    ? 'Question'
                    : isAwaitingApproval
                    ? 'Approval'
                    : isFailed
                    ? 'Paused'
                    : isFinished
                    ? 'Completed'
                    : 'Working'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* PROMINENT HUMAN APPROVAL GATE CARD — Right below the progress circle */}
        {isAwaitingApproval && awaitingTask && (
          <div
            ref={approvalGateRef}
            data-testid="approval-gate-card"
            className="mt-5 p-4 sm:p-5 rounded-2xl bg-amber-50/90 border-2 border-[#C89B2B] shadow-sm space-y-3.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 rounded-xl bg-white text-[#8B6608] border border-[#C89B2B]/50 shrink-0 shadow-2xs">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8B6608]">
                    <span>
                      {advancedMode
                        ? `Paused at Step ${awaitingTaskIndex >= 0 ? awaitingTaskIndex + 1 : totalSteps} of ${totalSteps}`
                        : 'Quick Review Before Finishing'}
                    </span>
                    <span>·</span>
                    <span>
                      {isWebsitePublishGate ? 'Website Publishing (Draft Preview)' : 'Your Approval'}
                    </span>
                  </div>
                  <h3 className="font-editorial text-base sm:text-lg font-bold text-neutral-950">
                    {awaitingTask.title}
                  </h3>
                  <p className="text-xs sm:text-sm text-neutral-700 font-sans leading-relaxed">
                    {awaitingTask.approvalReason ||
                      (isWebsitePublishGate
                        ? 'Your starter website preview is ready. Before finishing, confirm whether to finalize this draft preview or skip publishing for now.'
                        : 'Execution paused here so you can review and confirm before continuing.')}
                  </p>
                </div>
              </div>
            </div>

            {awaitingTask.simulated && (
              <div className="px-3.5 py-2.5 rounded-xl bg-white/90 border border-amber-200 text-xs text-neutral-700">
                <strong>Private draft protection:</strong> Choosing{' '}
                <strong>Approve &amp; Finalize Preview</strong> keeps your website as a safe private preview (not published publicly), or choose{' '}
                <strong>Skip Publishing</strong> — either option completes your final check and finishes your mission.
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-0.5">
              {onApproveTask && (
                <button
                  type="button"
                  onClick={() => onApproveTask(awaitingTask.id)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs sm:text-sm flex items-center gap-2 cursor-pointer shadow-xs"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />
                  <span>
                    {isWebsitePublishGate || awaitingTask.simulated
                      ? 'Approve & Finalize Preview'
                      : 'Approve & Continue'}
                  </span>
                </button>
              )}
              {onRejectTask && (
                <button
                  type="button"
                  onClick={() => onRejectTask(awaitingTask.id)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-300 text-xs sm:text-sm font-medium flex items-center gap-2 cursor-pointer"
                >
                  <SkipForward className="w-4 h-4 text-neutral-500" />
                  <span>{isWebsitePublishGate ? 'Skip Publishing' : 'Skip This Step'}</span>
                </button>
              )}
              {effectivePrototypeUrl && (
                <a
                  href={effectivePrototypeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border border-emerald-300 text-xs sm:text-sm font-semibold inline-flex items-center gap-2"
                >
                  <ExternalLink className="w-4 h-4 text-emerald-700" />
                  <span>Open Prototype Link</span>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Technical Tool Counters — Visible in Advanced Mode only */}
        {advancedMode && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-5 mt-5 border-t border-neutral-200">
            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <div className="text-[10px] font-mono text-neutral-500 uppercase flex items-center gap-1">
                <Calculator className="w-3 h-3 text-emerald-700" />
                Real Execution
              </div>
              <div className="text-sm font-mono font-bold text-emerald-800 mt-1 tabular-nums">
                {realTasks.filter((t) => t.status === 'completed').length} / {realTasks.length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <div className="text-[10px] font-mono text-neutral-500 uppercase flex items-center gap-1">
                <Cpu className="w-3 h-3 text-[#B48418]" />
                AI Synthesis
              </div>
              <div className="text-sm font-mono font-bold text-neutral-950 mt-1 tabular-nums">
                {aiTasks.filter((t) => t.status === 'completed').length} / {aiTasks.length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <div className="text-[10px] font-mono text-neutral-500 uppercase flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-neutral-600" />
                Simulated
              </div>
              <div className="text-sm font-mono font-bold text-neutral-800 mt-1 tabular-nums">
                {simulatedTasks.filter((t) => t.status === 'simulated' || t.status === 'completed').length} /{' '}
                {simulatedTasks.length}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <div className="text-[10px] font-mono text-neutral-500 uppercase flex items-center gap-1">
                <ShieldAlert className="w-3 h-3 text-[#B48418]" />
                Approvals
              </div>
              <div className="text-sm font-mono font-bold text-[#8B6608] mt-1 tabular-nums">
                {approvalTasks.filter((t) => t.status === 'awaiting_approval').length} Pending
              </div>
            </div>
            <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
              <div className="text-[10px] font-mono text-neutral-500 uppercase flex items-center gap-1">
                <AlertCircle className="w-3 h-3 text-rose-600" />
                Failures
              </div>
              <div
                className={`text-sm font-mono font-bold mt-1 tabular-nums ${
                  failedTasks.length > 0 ? 'text-rose-700' : 'text-neutral-700'
                }`}
              >
                {failedTasks.length} Failed
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Audio Reader Bar */}
      {hasReadableResponses && (advancedMode || safeSpeechState.status !== 'idle') && (
        <div className="bg-white border border-neutral-200 px-4 py-2.5 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs shadow-2xs">
          <div className="flex items-center gap-2 text-neutral-700">
            <Volume2 className="w-4 h-4 text-[#B48418]" />
            <span>Read progress aloud</span>
            {safeSpeechState.isSequence && safeSpeechState.status !== 'idle' && (
              <span className="text-[#8B6608] font-mono tabular-nums">
                ({safeSpeechState.queueIndex}/{safeSpeechState.queueTotal})
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!safeSpeechState.supported ? (
              <span className="text-neutral-400 text-[11px]">Voice reader unavailable</span>
            ) : safeSpeechState.isSequence && safeSpeechState.status === 'playing' ? (
              <>
                <button
                  type="button"
                  onClick={onPauseSpeech}
                  className="px-2.5 py-1 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/45 text-[#8B6608] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </button>
                <button
                  type="button"
                  onClick={onStopSpeech}
                  className="px-2.5 py-1 rounded-lg bg-white border border-neutral-300 text-neutral-700 flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              </>
            ) : safeSpeechState.isSequence && safeSpeechState.status === 'paused' ? (
              <>
                <button
                  type="button"
                  onClick={onResumeSpeech}
                  className="px-2.5 py-1 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/45 text-[#8B6608] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Resume</span>
                </button>
                <button
                  type="button"
                  onClick={onStopSpeech}
                  className="px-2.5 py-1 rounded-lg bg-white border border-neutral-300 text-neutral-700 flex items-center gap-1 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onSpeakSequence}
                className="px-3 py-1 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 flex items-center gap-1.5 cursor-pointer"
              >
                <Volume2 className="w-3.5 h-3.5 text-[#B48418]" />
                <span>Listen</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Planning State */}
      {isPlanning && (
        <div className="bg-white border border-[#C89B2B]/50 p-5 sm:p-6 rounded-2xl flex items-center gap-4 shadow-xs">
          <div className="w-7 h-7 border-2 border-[#C89B2B] border-t-transparent rounded-full animate-spin shrink-0" />
          <div className="space-y-1">
            <div className="text-sm font-semibold text-neutral-950 flex items-center gap-1.5">
              <Brain className="w-4 h-4 text-[#B48418]" />
              <span>Understanding your goal &amp; mapping out the best path</span>
            </div>
            <p className="text-xs text-neutral-600 font-sans">
              Breaking your request into clear, reliable steps so nothing important is guessed or skipped.
            </p>
          </div>
        </div>
      )}

      {/* Paused / Checkpoint Resume Card */}
      {(mission.status === 'paused' || (mission.status === 'executing' && !isLoopRunning)) && (
        <div className="bg-amber-50/70 border border-amber-200 p-5 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#8B6608] flex items-center gap-1.5">
              <Play className="w-3.5 h-3.5" />
              <span>Paused — your progress is saved</span>
            </div>
            <p className="text-xs text-neutral-700 font-sans">
              {completedSteps} of {totalSteps} step(s) finished so far. Ready to continue right where we left off.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {(onContinueWithEstimates || onResumeMission) && (
              <button
                type="button"
                onClick={onContinueWithEstimates || onResumeMission}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center justify-center gap-2 shrink-0 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current text-[#D4AF37]" />
                <span>Continue with estimates</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ONE QUESTION AT A TIME CLARIFICATION FLOW */}
      {isAwaitingClarification && questions.length > 0 && (
        <div className="bg-white border border-[#C89B2B]/60 p-5 sm:p-6 rounded-2xl shadow-sm space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-[#C89B2B]/12 text-[#8B6608] border border-[#C89B2B]/35 shrink-0">
              <MessageSquareMore className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <div className="text-xs font-semibold text-[#8B6608]">
                Quick question {safeQuestionIdx + 1} of {questions.length}
              </div>
              <h3 className="font-editorial text-base sm:text-lg font-bold text-neutral-950">
                Let&apos;s make sure I get this right for you
              </h3>
              <p className="text-xs text-neutral-600 font-sans leading-relaxed">
                I never guess details like business names, pricing, or contact info. Answer one question at a time, or use placeholders if you&apos;d rather fill those in later.
              </p>
            </div>
          </div>

          {!advancedMode ? (
            <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-3">
              <label
                htmlFor="phoenix-single-clarification"
                className="block text-sm font-medium text-neutral-950 leading-snug"
              >
                {currentQuestion}
              </label>
              <input
                id="phoenix-single-clarification"
                type="text"
                value={clarificationInputs[currentQuestion] || ''}
                onChange={(e) =>
                  setClarificationInputs((prev) => ({
                    ...prev,
                    [currentQuestion]: e.target.value,
                  }))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    if (safeQuestionIdx < questions.length - 1) {
                      setActiveQuestionIdx((i) => i + 1);
                    } else if (onSubmitClarifications) {
                      onSubmitClarifications(clarificationInputs);
                    }
                  }
                }}
                placeholder="Type your answer here..."
                className="w-full rounded-xl bg-white border border-neutral-300 focus:border-[#C89B2B] px-3.5 py-3 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none font-sans"
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  {safeQuestionIdx > 0 && (
                    <button
                      type="button"
                      onClick={() => setActiveQuestionIdx((i) => Math.max(0, i - 1))}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs text-neutral-800 flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                  )}
                  {onProceedWithPlaceholders && (
                    <button
                      type="button"
                      onClick={onProceedWithPlaceholders}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs text-neutral-700 cursor-pointer"
                    >
                      Use placeholders for all
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {safeQuestionIdx < questions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() => setActiveQuestionIdx((i) => i + 1)}
                      className="min-h-[44px] px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>Next question</span>
                      <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
                    </button>
                  ) : (
                    onSubmitClarifications && (
                      <button
                        type="button"
                        onClick={() => onSubmitClarifications(clarificationInputs)}
                        className="min-h-[44px] px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />
                        <span>Continue &amp; Build</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {questions.map((question, idx) => (
                <div key={idx} className="space-y-1.5">
                  <label className="block text-xs font-sans font-medium text-neutral-900">
                    {idx + 1}. {question}
                  </label>
                  <input
                    type="text"
                    value={clarificationInputs[question] || ''}
                    onChange={(e) =>
                      setClarificationInputs((prev) => ({
                        ...prev,
                        [question]: e.target.value,
                      }))
                    }
                    placeholder="Type your answer (leave blank to keep as a placeholder)..."
                    className="w-full rounded-xl bg-neutral-50 border border-neutral-300 focus:bg-white focus:border-[#C89B2B] px-3.5 py-2.5 text-xs text-neutral-950 placeholder:text-neutral-400 focus:outline-none font-sans"
                  />
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3 pt-2">
                {onSubmitClarifications && (
                  <button
                    type="button"
                    onClick={() => onSubmitClarifications(clarificationInputs)}
                    className="min-h-[42px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />
                    <span>Submit Details &amp; Build</span>
                  </button>
                )}
                {onProceedWithPlaceholders && (
                  <button
                    type="button"
                    onClick={onProceedWithPlaceholders}
                    className="min-h-[42px] px-4 py-2.5 rounded-xl bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-300 font-mono text-xs flex items-center gap-2 cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4 text-[#B48418]" />
                    <span>Proceed with [PLACEHOLDER] Markers</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <ResponseActionBar
            responseId={`resp-clarification-${mission.id}`}
            missionId={mission.id}
            label="Clarification Questions"
            textToCopy={questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}
            textToSpeak={`Questions to clarify: ${questions.join('. ')}`}
            currentRating={mission.responseFeedback?.[`resp-clarification-${mission.id}`]?.rating}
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

      {/* Real-Time Sub-Agent Reasoning Graph (Full Monitor Telemetry) */}
      {mission.tasks.length > 0 && (
        <SubAgentReasoningGraph
          mission={mission}
          animationsEnabled={animationsEnabled}
          onSelectArtifact={onSelectArtifact}
          defaultOpen
        />
      )}

      {/* Parallel Running Wave Card */}
      {mission.status === 'executing' && runningTasks.length >= 2 && (
        <div className="bg-white border border-[#C89B2B]/45 p-5 rounded-2xl space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#8B6608] flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-[#B48418]" />
              Working on {runningTasks.length} independent steps at the same time
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {runningTasks.map((rt) => (
              <div
                key={rt.id}
                className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 flex items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  {advancedMode && (
                    <div className="text-[10px] font-mono text-[#8B6608] uppercase">
                      {rt.stage} · {rt.tool} [{rt.toolType}]
                    </div>
                  )}
                  <div className="text-xs sm:text-sm font-semibold text-neutral-950 truncate">
                    {rt.title}
                  </div>
                  <p className="text-xs text-neutral-600 font-sans line-clamp-2">{rt.description}</p>
                </div>
                <div className="w-4 h-4 border-2 border-[#C89B2B] border-t-transparent rounded-full animate-spin shrink-0 mt-1" />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Single Active Step Card */}
      {currentTask && mission.status === 'executing' && runningTasks.length < 2 && (
        <div className="bg-white border border-neutral-200 p-5 rounded-2xl shadow-xs space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="text-xs font-medium text-[#8B6608]">
                {advancedMode
                  ? `Executing · ${currentTask.stage} · ${currentTask.tool}`
                  : 'Currently working on'}
              </div>
              <h3 className="font-editorial text-base sm:text-lg font-bold text-neutral-950">
                {currentTask.title}
              </h3>
              <p className="text-xs sm:text-sm text-neutral-600 font-sans">
                {currentTask.description}
              </p>
            </div>
            {advancedMode && (
              <span className="text-[11px] font-mono px-2.5 py-1 rounded border bg-neutral-50 text-neutral-800 border-neutral-200 shrink-0">
                {currentTask.toolType}
              </span>
            )}
          </div>

          {currentTask.reasoning && (
            <div className="p-3.5 rounded-xl border border-neutral-200 bg-neutral-50 text-xs text-neutral-800 space-y-2">
              {advancedMode && (
                <div className="flex items-center gap-1.5 text-[#8B6608] font-mono text-[11px] uppercase">
                  <Terminal className="w-3.5 h-3.5" />
                  Live Cognitive Stream
                </div>
              )}
              <p className="font-sans leading-relaxed">{currentTask.reasoning}</p>
              <ResponseActionBar
                responseId={`resp-task-${currentTask.id}`}
                missionId={mission.id}
                label={currentTask.title}
                textToCopy={currentTask.reasoning}
                textToSpeak={`${currentTask.title}. ${currentTask.reasoning}`}
                currentRating={mission.responseFeedback?.[`resp-task-${currentTask.id}`]?.rating}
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
        </div>
      )}

      {/* Live Intermediate Deliverables Preview */}
      {mission.artifacts.length > 0 && activeLiveArtifact && (
        <div className="bg-white border border-neutral-200 p-5 rounded-2xl space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-neutral-950 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-[#B48418]" />
                  <span>
                    {isFinished
                      ? `Deliverables Ready (${mission.artifacts.length})`
                      : `Ready So Far — Live Deliverables (${mission.artifacts.length})`}
                  </span>
                </span>
                <SourceLabel
                  kind={inferArtifactSourceLabel(
                    activeLiveArtifact,
                    mission.tasks.find((t) => t.id === activeLiveArtifact.stepId),
                    isDemoExample
                  )}
                  surface="light"
                  compact
                />
              </div>
              <p className="text-xs text-neutral-600">
                {isFinished
                  ? 'Preview generated prototypes, strategies, and financial tables directly below.'
                  : 'Inspect finished outputs right away while remaining steps continue running.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {effectivePrototypeUrl && (
                <>
                  <a
                    href={effectivePrototypeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-300 text-xs text-emerald-900 font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Open Prototype Link</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleCopyPrototypeLink()}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-xs text-neutral-800 font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedPrototypeLink ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-700">Link Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-neutral-500" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </>
              )}
              {onSelectArtifact && (
                <button
                  type="button"
                  onClick={() => onSelectArtifact(activeLiveArtifact)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-xs text-neutral-800 font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#B48418]" />
                  <span>Full View</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDownloadLiveArtifact(activeLiveArtifact)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-xs text-white font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Download</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {mission.artifacts.map((art) => {
              const selected = art.id === activeLiveArtifact.id;
              return (
                <button
                  key={art.id}
                  type="button"
                  onClick={() => setSelectedLiveArtifactId(art.id)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-amber-50 border-[#C89B2B] text-[#8B6608]'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-700 hover:border-neutral-300'
                  }`}
                >
                  <FileCode className="w-3.5 h-3.5 shrink-0" />
                  <span>{art.name}</span>
                </button>
              );
            })}
          </div>

          {activeLiveArtifact.format === 'html' || activeLiveArtifact.name.endsWith('.html') ? (
            <div className="space-y-3">
              {/* Responsive Viewport Switcher Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-neutral-50 border border-neutral-200">
                <span className="text-xs font-medium text-neutral-600">
                  Responsive Preview Width
                </span>
                <div className="flex flex-wrap items-center gap-1 bg-white border border-neutral-200 rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('desktop')}
                    className={`min-h-[34px] px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                      previewViewport === 'desktop'
                        ? 'bg-neutral-950 text-white'
                        : 'text-neutral-700 hover:text-neutral-950'
                    }`}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Desktop (1280px)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('tablet')}
                    className={`min-h-[34px] px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                      previewViewport === 'tablet'
                        ? 'bg-neutral-950 text-white'
                        : 'text-neutral-700 hover:text-neutral-950'
                    }`}
                  >
                    <Tablet className="w-3.5 h-3.5" />
                    <span>Tablet (768px)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewViewport('mobile')}
                    className={`min-h-[34px] px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                      previewViewport === 'mobile'
                        ? 'bg-neutral-950 text-white'
                        : 'text-neutral-700 hover:text-neutral-950'
                    }`}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                    <span>Mobile (375px)</span>
                  </button>
                </div>
              </div>

              <div className="rounded-xl overflow-x-auto border border-neutral-200 bg-neutral-100 p-2 sm:p-3 flex justify-center">
                <div
                  className={`bg-white border border-neutral-200 rounded-lg overflow-hidden shadow-xs transition-all duration-200 ${
                    previewViewport === 'mobile'
                      ? 'w-[375px] max-w-full'
                      : previewViewport === 'tablet'
                      ? 'w-[768px] max-w-full'
                      : 'w-full max-w-[1280px]'
                  }`}
                >
                  <iframe
                    title={`Live preview of ${activeLiveArtifact.name}`}
                    srcDoc={normalizePrototypeAssetsForOrigin(
                      activeLiveArtifact.content,
                      typeof window !== 'undefined' ? window.location.origin : ''
                    )}
                    sandbox="allow-scripts"
                    className="w-full h-[380px] bg-white border-0"
                  />
                </div>
              </div>

              {showContinuationPanel && onContinueMission && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    1-Click Refinements:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    {ONE_CLICK_REFINEMENT_CHIPS.map((chip) => (
                      <button
                        key={`live-${chip.id}`}
                        type="button"
                        disabled={isContinuing}
                        onClick={() => void onContinueMission(chip.prompt, chip.mode)}
                        className="px-3 py-1.5 rounded-lg bg-amber-50/75 hover:bg-amber-100 border border-[#C89B2B]/45 text-xs font-semibold text-[#7A5806] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {chip.id === 'chip-add-faq' ? (
                          <HelpCircle className="w-3.5 h-3.5 text-[#B48418]" />
                        ) : chip.id === 'chip-refine-pricing' ? (
                          <BadgeDollarSign className="w-3.5 h-3.5 text-[#B48418]" />
                        ) : (
                          <Palette className="w-3.5 h-3.5 text-[#B48418]" />
                        )}
                        <span>{chip.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4 max-h-72 overflow-y-auto">
              <pre className="text-xs text-neutral-900 font-mono whitespace-pre-wrap leading-relaxed">
                {activeLiveArtifact.content}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Step Checklist */}
      {mission.tasks.length > 0 && (
        <div className="bg-white border border-neutral-200 p-5 rounded-2xl space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-700">
              {advancedMode ? 'Step Pipeline & Verification Status' : 'Step-by-step progress'}
            </h3>
            <span className="text-xs text-neutral-500 tabular-nums">
              {completedSteps}/{totalSteps} finished
            </span>
          </div>

          <div className="space-y-2">
            {mission.tasks.map((task, idx) => {
              const resolvedPublish = isResolvedSitePublisherTask(task);
              const stepVerifiedGreen = shouldCelebrateStep(task) || resolvedPublish;
              const isSimulatedDone =
                !resolvedPublish &&
                (task.status === 'simulated' ||
                  (task.status === 'completed' && (task.toolType === 'SIMULATED' || task.simulated)));

              return (
                <div
                  key={task.id}
                  className={`p-3 rounded-xl border flex items-start justify-between gap-3 transition-colors ${
                    stepVerifiedGreen
                      ? 'bg-emerald-50/45 border-emerald-200'
                      : isSimulatedDone
                      ? 'bg-amber-50/30 border-amber-200'
                      : task.status === 'failed'
                      ? 'bg-rose-50 border-rose-200'
                      : task.status === 'running'
                      ? 'bg-amber-50/50 border-[#C89B2B]'
                      : 'bg-neutral-50/70 border-neutral-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    {stepVerifiedGreen ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : isSimulatedDone ? (
                      <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    ) : task.status === 'failed' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    ) : task.status === 'running' ? (
                      <div className="w-4 h-4 border-2 border-[#C89B2B] border-t-transparent rounded-full animate-spin shrink-0 mt-0.5" />
                    ) : task.status === 'awaiting_approval' ? (
                      <ShieldAlert className="w-4 h-4 text-[#B48418] shrink-0 mt-0.5" />
                    ) : task.status === 'skipped' ? (
                      <SkipForward className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                    ) : (
                      <Clock className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="text-xs sm:text-sm font-medium text-neutral-950">
                          <span className="text-neutral-400 font-mono mr-1.5">{idx + 1}.</span>
                          {task.title}
                        </div>
                        {(task.status === 'completed' || resolvedPublish || isSimulatedDone) && (
                          <SourceLabel
                            kind={inferTaskSourceLabel(task, isDemoExample)}
                            surface="light"
                            compact
                          />
                        )}
                      </div>
                      {resolvedPublish && (
                        <div className="text-[11px] text-emerald-800">
                          {task.status === 'skipped'
                            ? 'Publishing skipped at your request — local prototype preview kept ready'
                            : 'Local draft preview finalized (prototype preview only, not published live)'}
                        </div>
                      )}
                      {isSimulatedDone && (
                        <div className="text-[11px] text-amber-800">
                          Simulated draft only — external action was NOT completed
                        </div>
                      )}
                      {task.status === 'failed' && task.error && (
                        <div className="text-[11px] text-rose-800">
                          {toFriendlyCustomerError(task.error, task.tool)}
                        </div>
                      )}
                      {advancedMode && (
                        <div className="text-[10px] font-mono text-neutral-500">
                          {task.tool} [{task.toolType}] · {task.status}
                          {typeof task.executionTimeMs === 'number'
                            ? ` · ${Math.round(task.executionTimeMs)}ms`
                            : ''}
                        </div>
                      )}
                    </div>
                  </div>

                  {task.outputArtifact && onSelectArtifact && (
                    <button
                      type="button"
                      onClick={() => onSelectArtifact(task.outputArtifact!)}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-[11px] font-medium text-neutral-800 shrink-0 cursor-pointer"
                    >
                      Open
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Failure Recovery Panel */}
      {isFailed && (
        <div className="bg-amber-50/75 border border-[#C89B2B]/55 p-5 sm:p-6 rounded-2xl space-y-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 rounded-xl bg-white text-[#8B6608] border border-[#C89B2B]/40 shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div className="space-y-1 flex-1">
              <h4 className="font-editorial font-bold text-base text-neutral-950">
                We paused safely — ready to keep moving
              </h4>
              <p className="text-xs sm:text-sm text-neutral-700 font-sans">
                {failedTask
                  ? toFriendlyCustomerError(failedTask.error, failedTask.tool)
                  : 'A step could not finish on its own, and your completed work has been saved.'}
              </p>
              {failedTask?.recoveryStrategy && (
                <div className="mt-2 p-3 rounded-xl bg-white border border-amber-200 text-xs text-neutral-800 font-sans">
                  {toFriendlyRecoveryNote(failedTask.recoveryStrategy, failedTask.tool)}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {onContinueWithEstimates && (
              <button
                type="button"
                onClick={onContinueWithEstimates}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Play className="w-4 h-4 fill-current text-[#D4AF37]" />
                <span>Continue with estimates</span>
              </button>
            )}
            {failedTask && onRetryFailedTask && (
              <button
                type="button"
                onClick={() => onRetryFailedTask(failedTask.id)}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 text-neutral-900 border border-neutral-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#B48418]" />
                <span>Try This Step Again</span>
              </button>
            )}
            {!failedTask && mission.tasks.length === 0 && onRetryPlanning && (
              <button
                type="button"
                onClick={onRetryPlanning}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 text-neutral-900 border border-neutral-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#B48418]" />
                <span>Try Planning Again</span>
              </button>
            )}
            {onFinalizePartialDelivery && mission.tasks.length > 0 && (
              <button
                type="button"
                onClick={onFinalizePartialDelivery}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 text-neutral-800 border border-neutral-300 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Layers className="w-3.5 h-3.5 text-[#B48418]" />
                <span>Review Completed Work So Far</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Truthful Celebration / Completion Callout */}
      {isFinished && (
        <div className="space-y-4">
          <SuccessCelebrationBanner
            decision={celebrationDecision}
            animationsEnabled={animationsEnabled}
            artifactCount={mission.artifacts.length}
            primaryActionLabel={
              celebrationDecision.allowCelebrate ? 'View Executive Briefing' : 'Review Briefing & Notes'
            }
            onPrimaryAction={onViewReport}
          />

          {mission.report && (
            <ProofSourcesScorecard mission={mission} report={mission.report} />
          )}

          {(effectivePrototypeUrl || mission.artifacts.length > 0) && (
            <div className="bg-emerald-50/65 border border-emerald-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5 min-w-0">
                <div className="text-xs font-semibold text-emerald-900 flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {effectivePrototypeUrl
                      ? 'Starter Website Prototype Link & Launch Bundle Ready (Local Preview Only)'
                      : 'Complete Deliverables & Launch Bundle Ready'}
                  </span>
                </div>
                {effectivePrototypeUrl && (
                  <p className="text-xs text-emerald-800/90 font-mono truncate max-w-xl">
                    {effectivePrototypeUrl}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {mission.artifacts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => downloadFullLaunchBundle(mission, mission.report, effectivePrototypeUrl)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                  >
                    <Package className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Download Full Launch Bundle (.zip)</span>
                  </button>
                )}
                {effectivePrototypeUrl && (
                  <>
                    <a
                      href={effectivePrototypeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Open Prototype Link</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void handleCopyPrototypeLink()}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-emerald-300 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedPrototypeLink ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-emerald-700" />}
                      <span>{copiedPrototypeLink ? 'Copied' : 'Copy Link'}</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Continuous Improvement & Version History after Execution / Pause / Failure */}
      {showContinuationPanel && onContinueMission && (
        <MissionContinuationPanel
          mission={mission}
          isBusy={isContinuing}
          onContinueMission={onContinueMission}
          onRestoreVersion={onRestoreVersion}
        />
      )}

      {/* Mid-Mission Inline Question Assistant */}
      <div className="bg-white border border-neutral-200 p-5 rounded-2xl space-y-3 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-neutral-950">
              Ask a question about this mission
            </h4>
            <p className="text-xs text-neutral-600">
              Ask PHOENIX about what&apos;s happening, or apply a direct follow-up instruction.
            </p>
          </div>
        </div>

        {companionTurns.length > 0 && (
          <div className="space-y-2 max-h-60 overflow-y-auto p-3 rounded-xl bg-neutral-50 border border-neutral-200">
            {companionTurns.map((turn) => (
              <div
                key={turn.id}
                className={`text-xs leading-relaxed p-2.5 rounded-lg ${
                  turn.role === 'user'
                    ? 'bg-neutral-950 text-white ml-6'
                    : 'bg-white border border-neutral-200 text-neutral-900 mr-6 whitespace-pre-wrap'
                }`}
              >
                <span
                  className={`font-semibold text-[11px] block mb-0.5 ${
                    turn.role === 'user' ? 'text-[#D4AF37]' : 'text-[#8B6608]'
                  }`}
                >
                  {turn.role === 'user' ? 'You' : 'PHOENIX'}
                </span>
                {turn.text}
              </div>
            ))}
          </div>
        )}

        {companionError && (
          <div className="text-xs text-rose-800 bg-rose-50 border border-rose-200 p-2.5 rounded-lg flex items-center justify-between gap-3">
            <span>{companionError}</span>
            {failedCompanionPrompt && (
              <button
                type="button"
                disabled={companionSending}
                onClick={() => void sendCompanionQuestion(failedCompanionPrompt)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 font-medium flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}

        <form onSubmit={handleCompanionAsk} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={companionInput}
            onChange={(e) => setCompanionInput(e.target.value)}
            placeholder="Ask PHOENIX a question about this mission..."
            className="flex-1 min-h-[44px] bg-neutral-50 border border-neutral-300 focus:bg-white rounded-xl px-3.5 py-2 text-xs sm:text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none focus:border-[#C89B2B]"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={companionSending || !companionInput.trim()}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 text-xs font-medium flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5 text-[#B48418]" />
              <span>{companionSending ? 'Asking...' : 'Ask'}</span>
            </button>

            {onContinueMission && (
              <button
                type="button"
                disabled={!companionInput.trim() || isPlanning || isContinuing}
                onClick={() => {
                  const text = companionInput.trim();
                  if (!text) return;
                  setCompanionInput('');
                  void onContinueMission(text);
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                title="Apply this instruction directly to this mission"
              >
                <Wand2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Apply Update</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Live Web Sources Checked */}
      {mission.groundingSources && mission.groundingSources.length > 0 && (
        <div className="bg-white border border-neutral-200 p-5 rounded-2xl space-y-3 shadow-xs">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-[#B48418]" />
              Sources checked online ({mission.groundingSources.length})
            </h4>
          </div>
          <div className="flex flex-wrap gap-2">
            {mission.groundingSources.map((src, idx) => (
              <a
                key={`${src.uri}-${idx}`}
                href={src.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-50 hover:bg-white border border-neutral-200 hover:border-[#C89B2B]/60 text-xs text-neutral-800 transition-colors"
              >
                <span className="truncate max-w-[260px]">{src.title}</span>
                <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#B48418]" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Individual Files Drawer / Toggle */}
      {mission.artifacts.length > 0 && (
        <div className="bg-white border border-neutral-200 p-4 sm:p-5 rounded-2xl space-y-3 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setShowRawFiles((prev) => !prev)}
              aria-expanded={showRawFiles}
              className="flex items-center gap-2 text-xs font-semibold text-neutral-800 hover:text-neutral-950 cursor-pointer min-h-[36px]"
            >
              <FileCode className="w-4 h-4 text-[#B48418]" />
              <span>Individual files created ({mission.artifacts.length})</span>
              <span className="text-neutral-500 font-normal">
                · {showRawFiles ? 'Hide' : 'Show raw files'}
              </span>
            </button>
            <span className="text-xs text-neutral-500">Click any file to view or download</span>
          </div>

          {showRawFiles && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-1">
              {mission.artifacts.map((art) => {
                const linkedTask = mission.tasks.find((t) => t.id === art.stepId);
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onSelectArtifact && onSelectArtifact(art)}
                    className="bg-neutral-50/70 border border-neutral-200 hover:border-[#C89B2B] p-3.5 rounded-xl cursor-pointer group flex items-center justify-between text-left transition-all shadow-2xs"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="p-2 rounded-lg border bg-white border-neutral-200 text-[#B48418] shrink-0">
                        <FileCode className="w-4 h-4" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="text-xs font-medium text-neutral-950 truncate group-hover:text-[#8B6608] transition-colors">
                          {art.name}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <SourceLabel
                            kind={inferArtifactSourceLabel(art, linkedTask, isDemoExample)}
                            surface="light"
                            compact
                          />
                          {advancedMode && (
                            <span className="text-[10px] text-neutral-500 uppercase font-mono">
                              {art.format}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-neutral-400 group-hover:text-[#B48418] shrink-0" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <AiDisclaimerFooter className="pt-2 px-2" />
    </div>
  );
};
