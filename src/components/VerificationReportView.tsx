import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  FileCode,
  Download,
  Sparkles,
  RotateCcw,
  AlertCircle,
  XCircle,
  Calculator,
  Cpu,
  ShieldAlert,
  Volume2,
  ThumbsUp,
  ThumbsDown,
  Zap,
  Clock,
  Globe,
  ExternalLink,
  Maximize2,
  X,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  BookOpen,
  TrendingUp,
  Monitor,
  Tablet,
  Smartphone,
  SkipForward,
  CheckSquare,
  Square as SquareIcon,
  Image as ImageIcon,
  FolderOpen,
  Copy,
  Check,
  Package,
  Pause,
  Play,
  Square,
  FileText,
  MapPin,
  Compass,
  Lightbulb,
  ListChecks,
  ArrowRight,
  Paperclip,
} from 'lucide-react';
import {
  VerificationReport,
  Artifact,
  Mission,
  ResponseFeedbackRating,
  VerificationLayerDetail,
} from '../types/agent';
import { SpeechState } from '../utils/speech';
import { evaluateMissionCelebration, isResolvedSitePublisherTask } from '../utils/celebration';
import { SuccessCelebrationBanner } from './SuccessCelebrationBanner';
import { MissionContinuationPanel, ONE_CLICK_REFINEMENT_CHIPS } from './MissionContinuationPanel';
import { ProofSourcesScorecard } from './ProofSourcesScorecard';
import { GoogleBusinessConnectCard } from './GoogleBusinessConnectCard';
import { PhoenixEmblem } from './PhoenixEmblem';
import { downloadFullLaunchBundle } from '../utils/launchBundle';
import { toFriendlyCustomerError } from '../utils/customerMessages';
import { SourceLabel, inferArtifactSourceLabel } from './SourceLabel';
import {
  BlueprintSection,
  CostPricingTable,
  buildExecutiveBriefingText,
  extractInlineResultsModel,
  ItemProvenanceLabel,
  MarkdownBlock,
} from '../utils/deliverableParser';
import { isValidHtmlContent, missionExpectsWebsite } from '../utils/missionStatus';
import { SearchPerformanceChart } from './SearchPerformanceChart';
import {
  UnboxedProse,
  cleanGroundedProseForDisplay,
  renderInlineFormattedText as renderCleanInlineFormattedText,
  stripOuterCodeFence,
} from './UnboxedProse';
import { AiDisclaimerFooter } from './AiDisclaimerFooter';
import { loadLocalPrototypeHtml } from '../services/localPersistence';
import {
  buildShareablePrototypeUrl,
  normalizePrototypeAssetsForOrigin,
} from '../../shared/prototypeShare';

interface VerificationReportViewProps {
  report: VerificationReport;
  mission: Mission;
  missions?: Mission[];
  idToken?: string | null;
  prototypeUrl?: string;
  advancedMode?: boolean;
  animationsEnabled?: boolean;
  onToggleAdvancedMode?: () => void;
  onSelectArtifact?: (artifact: Artifact) => void;
  onSelectMission?: (mission: Mission) => void;
  onRerun: () => void;
  onForkGoal: () => void;
  onRetryWebsitePrototype?: () => Promise<void> | void;
  isRetryingWebsite?: boolean;
  onApproveTask?: (taskId: string) => void;
  onRejectTask?: (taskId: string) => void;
  onContinueMission?: (
    instruction: string,
    actionMode?: 'continue' | 'improve' | 'add' | 'fix'
  ) => Promise<void> | void;
  onRestoreVersion?: (versionNumber: number) => Promise<void> | void;
  isContinuing?: boolean;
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

const PROVENANCE_STYLES: Record<ItemProvenanceLabel, string> = {
  Verified: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Estimated: 'bg-sky-50 text-sky-900 border-sky-200',
  Illustrative: 'bg-neutral-100 text-neutral-800 border-neutral-300',
  'System check': 'bg-amber-50 text-[#8B6608] border-[#C89B2B]/45',
};

function ProvenanceBadge({ label }: { label: ItemProvenanceLabel }) {
  const icon =
    label === 'Verified' ? (
      <CheckCircle2 className="w-3 h-3 shrink-0" />
    ) : label === 'System check' ? (
      <Calculator className="w-3 h-3 shrink-0" />
    ) : label === 'Illustrative' ? (
      <BookOpen className="w-3 h-3 shrink-0" />
    ) : (
      <TrendingUp className="w-3 h-3 shrink-0" />
    );

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-medium whitespace-nowrap ${PROVENANCE_STYLES[label]}`}
    >
      {icon}
      <span>{label}</span>
    </span>
  );
}

function isSafeHttpUrl(raw?: string): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Safe React JSX inline markdown & highlight formatter (never uses dangerouslySetInnerHTML).
 * Supports markdown links, bare http/https URLs, bold highlights, italics, inline code,
 * and provenance / Estimated projection inline tags.
 */
function renderInlineFormattedText(text: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const tokenRegex =
    /(\[[^\]]+\]\(https?:\/\/[^)\s]+\)|https?:\/\/[^\s)]+|\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\((?:Estimated projection|Illustrative example|User-provided information|Calculated result)\)(?!\w)|\[[A-Z0-9_ ]{3,}\])/gi;
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      nodes.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];

    if (token.startsWith('[') && token.includes('](') && token.endsWith(')')) {
      const splitIdx = token.indexOf('](');
      const label = token.slice(1, splitIdx);
      const href = token.slice(splitIdx + 2, -1);
      if (isSafeHttpUrl(href)) {
        nodes.push(
          <a
            key={`lnk-${keyIdx++}`}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-medium text-[#8B6608] underline decoration-[#C89B2B]/55 underline-offset-2 hover:text-neutral-950"
          >
            <span>{label}</span>
            <ExternalLink className="w-3 h-3 inline shrink-0" />
          </a>
        );
      } else {
        nodes.push(label);
      }
    } else if (/^https?:\/\//i.test(token)) {
      const cleanUrl = token.replace(/[.,;:!?]+$/, '');
      const trailing = token.slice(cleanUrl.length);
      if (isSafeHttpUrl(cleanUrl)) {
        nodes.push(
          <React.Fragment key={`url-${keyIdx++}`}>
            <a
              href={cleanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-0.5 font-medium text-[#8B6608] underline decoration-[#C89B2B]/55 underline-offset-2 hover:text-neutral-950 break-all"
            >
              <span>{cleanUrl}</span>
              <ExternalLink className="w-3 h-3 inline shrink-0" />
            </a>
            {trailing}
          </React.Fragment>
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      const inner = token.slice(2, -2);
      if (/^estimated projection$/i.test(inner)) {
        nodes.push(
          <span
            key={`epb-${keyIdx++}`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 font-semibold text-[11px] align-baseline"
          >
            {inner}
          </span>
        );
      } else {
        nodes.push(
          <strong key={`b-${keyIdx++}`} className="font-semibold text-neutral-950">
            {inner}
          </strong>
        );
      }
    } else if (token.startsWith('*') && token.endsWith('*')) {
      const inner = token.slice(1, -1);
      if (/^(?:estimated projection|illustrative example|user-provided information|calculated result)$/i.test(inner)) {
        const isEst = /estimated|illustrative/i.test(inner);
        nodes.push(
          <span
            key={`epi-${keyIdx++}`}
            className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-medium align-baseline ${
              isEst
                ? 'bg-sky-50 border-sky-200 text-sky-900'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {inner}
          </span>
        );
      } else {
        nodes.push(
          <em key={`i-${keyIdx++}`} className="italic text-neutral-700">
            {inner}
          </em>
        );
      }
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1.5 py-0.5 rounded bg-neutral-100 border border-neutral-200 font-mono text-[12px] text-neutral-900"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (
      /^\((?:estimated projection|illustrative example|user-provided information|calculated result)\)$/i.test(
        token
      )
    ) {
      const cleanTag = token.slice(1, -1);
      const isEst = /estimated|illustrative/i.test(cleanTag);
      const isCalc = /calculated/i.test(cleanTag);
      nodes.push(
        <span
          key={`tag-${keyIdx++}`}
          className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[11px] font-medium align-baseline ${
            isEst
              ? 'bg-sky-50 border-sky-200 text-sky-900'
              : isCalc
              ? 'bg-amber-50 border-[#C89B2B]/40 text-[#8B6608]'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          {cleanTag}
        </span>
      );
    } else if (token.startsWith('[') && token.endsWith(']')) {
      nodes.push(
        <span
          key={`p-${keyIdx++}`}
          className="inline-block px-1.5 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/40 text-[#8B6608] font-mono text-[12px] font-medium"
        >
          {token}
        </span>
      );
    }
    lastIdx = tokenRegex.lastIndex;
  }

  if (lastIdx < text.length) {
    nodes.push(text.slice(lastIdx));
  }

  return nodes;
}

function renderSectionBlock(block: MarkdownBlock, idx: number): React.ReactNode {
  switch (block.type) {
    case 'heading':
      return (
        <h4
          key={idx}
          className="font-semibold text-sm sm:text-base text-neutral-950 pt-2 first:pt-0"
        >
          {renderInlineFormattedText(block.text)}
        </h4>
      );
    case 'blockquote': {
      const isEstimatedCallout = /estimated\s*projection|assumption/i.test(block.text);
      const isVerifiedCallout = /verified|world\s*bank|calculator-verified/i.test(block.text) && !isEstimatedCallout;
      return (
        <div
          key={idx}
          className={`p-4 rounded-xl border text-sm leading-relaxed space-y-1 ${
            isEstimatedCallout
              ? 'bg-sky-50/75 border-sky-200 text-sky-950'
              : isVerifiedCallout
              ? 'bg-emerald-50/65 border-emerald-200 text-emerald-950'
              : 'bg-amber-50/75 border-amber-200 text-neutral-900'
          }`}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider opacity-80">
            {isEstimatedCallout
              ? 'Estimated projection'
              : isVerifiedCallout
              ? 'Verified takeaway'
              : 'Key takeaway'}
          </div>
          <div>{renderInlineFormattedText(block.text)}</div>
        </div>
      );
    }
    case 'paragraph':
      return (
        <p key={idx} className="text-sm sm:text-[15px] text-neutral-800 leading-relaxed max-w-[74ch]">
          {renderInlineFormattedText(block.text)}
        </p>
      );
    case 'bullet_list':
      return (
        <ul key={idx} className="space-y-2 text-sm sm:text-[15px] text-neutral-800 leading-relaxed max-w-[74ch]">
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="flex items-start gap-2.5">
              {typeof item.checked === 'boolean' ? (
                item.checked ? (
                  <CheckSquare className="w-4 h-4 text-emerald-700 shrink-0 mt-1" />
                ) : (
                  <SquareIcon className="w-4 h-4 text-[#B48418] shrink-0 mt-1" />
                )
              ) : (
                <span className="w-1.5 h-1.5 rounded-full bg-[#B48418] shrink-0 mt-2" />
              )}
              <span className="min-w-0 flex-1">{renderInlineFormattedText(item.text)}</span>
            </li>
          ))}
        </ul>
      );
    case 'ordered_list':
      return (
        <ol key={idx} className="space-y-2 text-sm sm:text-[15px] text-neutral-800 leading-relaxed max-w-[74ch]">
          {block.items.map((item, itemIdx) => (
            <li key={itemIdx} className="flex items-start gap-2.5">
              <span className="font-mono text-xs font-bold text-[#8B6608] bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 shrink-0 mt-0.5 tabular-nums">
                {itemIdx + 1}
              </span>
              <span className="min-w-0 flex-1">{renderInlineFormattedText(item)}</span>
            </li>
          ))}
        </ol>
      );
    case 'table':
      return (
        <div key={idx} className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
          <table className="w-full min-w-[460px] text-left border-collapse text-sm">
            <thead>
              <tr className="bg-neutral-50 border-b border-neutral-200">
                {block.headers.map((header, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3.5 py-2.5 text-xs font-semibold text-neutral-700"
                  >
                    {header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 text-neutral-800">
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-neutral-50/60">
                  {block.headers.map((_, cIdx) => {
                    const cell = row[cIdx] || '';
                    const isNum = /[0-9]/.test(cell) && /(GH₵|GHS|\$|€|£|₦|KSh|%|\+)/.test(cell);
                    return (
                      <td
                        key={cIdx}
                        className={`px-3.5 py-2.5 align-top ${
                          cIdx === 0 ? 'font-medium text-neutral-950' : ''
                        } ${isNum ? 'font-mono tabular-nums text-[13px]' : ''}`}
                      >
                        {renderInlineFormattedText(cell)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

function ReadableSectionsList({
  sections,
  skipTableTitles,
}: {
  sections: BlueprintSection[];
  skipTableTitles?: Set<string>;
}) {
  return (
    <div className="divide-y divide-neutral-200">
      {sections.map((sec) => {
        const shouldSkipSecTable = skipTableTitles?.has(sec.title.toLowerCase());
        const visibleBlocks = sec.blocks.filter(
          (b) => b.type !== 'table' || !shouldSkipSecTable
        );
        if (visibleBlocks.length === 0) return null;
        return (
          <section key={sec.id} className="py-4 first:pt-0 last:pb-0 space-y-3">
            <h4 className="font-editorial font-bold text-base sm:text-lg text-neutral-950">
              {sec.title}
            </h4>
            <div className="space-y-3">
              {visibleBlocks.map((block, bIdx) => renderSectionBlock(block, bIdx))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function CostPricingTableCard({
  table,
  currencyCode,
}: {
  table: CostPricingTable;
  currencyCode: string;
}) {
  return (
    <div className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
      <div className="px-4 sm:px-5 py-3.5 bg-neutral-50 border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2">
        <div className="space-y-0.5">
          <h4 className="font-semibold text-sm sm:text-base text-neutral-950">{table.title}</h4>
          {table.subtitle && <p className="text-xs text-neutral-600">{table.subtitle}</p>}
        </div>
        <span className="text-xs font-mono font-semibold text-[#8B6608] bg-amber-50 border border-[#C89B2B]/35 px-2.5 py-1 rounded-md">
          Currency: {currencyCode}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[540px] text-left border-collapse">
          <thead>
            <tr className="border-b border-neutral-200 bg-white">
              {table.headers.map((header, idx) => (
                <th
                  key={idx}
                  className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-neutral-600"
                >
                  {header}
                </th>
              ))}
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-neutral-600 text-right">
                Status Label
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-neutral-200 text-sm text-neutral-900">
            {table.rows.map((row, rIdx) => (
              <tr key={rIdx} className="hover:bg-neutral-50/70 transition-colors">
                {row.cells.map((cell, cIdx) => {
                  const isNumericOrMoney =
                    /[0-9]/.test(cell) &&
                    (/(GH₵|GHS|\$|€|£|₦|KSh|USD|EUR|GBP|NGN|KES|orders|months|%|\+|\/|\*)/.test(
                      cell
                    ) ||
                      cIdx === row.cells.length - 1);
                  return (
                    <td
                      key={cIdx}
                      className={`px-4 py-3 align-top ${
                        cIdx === 0 ? 'font-medium text-neutral-950' : 'text-neutral-800'
                      } ${isNumericOrMoney ? 'font-mono tabular-nums text-[13px]' : ''}`}
                    >
                      {cell}
                    </td>
                  );
                })}
                <td className="px-4 py-3 align-top text-right">
                  <ProvenanceBadge label={row.label} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const VerificationReportView: React.FC<VerificationReportViewProps> = ({
  report,
  mission,
  missions = [],
  idToken = null,
  prototypeUrl,
  advancedMode = false,
  animationsEnabled = true,
  onToggleAdvancedMode,
  onSelectArtifact,
  onSelectMission,
  onRerun,
  onForkGoal,
  onRetryWebsitePrototype,
  isRetryingWebsite = false,
  onApproveTask,
  onRejectTask,
  onContinueMission,
  onRestoreVersion,
  isContinuing = false,
  onRateResponse,
  speechState,
  onSpeak,
  onSpeakSequence,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onReplaySpeech,
}) => {
  const [isFullscreenPreview, setIsFullscreenPreview] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [isAllFilesOpen, setIsAllFilesOpen] = useState(false);
  const [copiedPrototypeLink, setCopiedPrototypeLink] = useState(false);
  const [copiedFullBriefing, setCopiedFullBriefing] = useState(false);

  useEffect(() => {
    if (!isFullscreenPreview) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setIsFullscreenPreview(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isFullscreenPreview]);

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
  const briefingRespId = `resp-briefing-${mission.id}`;

  const feedbackEntries = Object.values(mission.responseFeedback || {});
  const likeCount = feedbackEntries.filter((f) => f.rating === 'up').length;
  const dislikeCount = feedbackEntries.filter((f) => f.rating === 'down').length;

  const failedSteps = report.metrics.failedSteps ?? 0;
  const skippedSteps = report.metrics.skippedSteps ?? 0;
  const llmReasoningSteps = report.metrics.llmReasoningSteps ?? 0;
  const simulatedToolsRun = report.metrics.simulatedToolsRun ?? 0;
  const realToolsExecuted = report.metrics.realToolsExecuted ?? 0;

  const [isGoogleConnectOpen, setIsGoogleConnectOpen] = useState(false);
  const [followUpInput, setFollowUpInput] = useState('');

  const inlineModel = extractInlineResultsModel(mission, report);
  const costTableTitles = new Set(inlineModel.costTables.map((t) => t.title.toLowerCase()));
  const websiteReady =
    Boolean(inlineModel.websiteArtifact) &&
    isValidHtmlContent(inlineModel.websiteArtifact?.content);
  const websiteIncomplete = missionExpectsWebsite(mission) && !websiteReady;
  const effectivePrototypeUrl = websiteReady
    ? prototypeUrl ||
      buildShareablePrototypeUrl(
        mission.id,
        inlineModel.websiteArtifact?.content || loadLocalPrototypeHtml(mission.id)
      )
    : undefined;

  const fullBriefingText = buildExecutiveBriefingText(
    mission,
    report,
    inlineModel,
    effectivePrototypeUrl
  );
  const cleanPlainBriefingText = cleanGroundedProseForDisplay(fullBriefingText, {
    stripUrls: true,
    stripSourceSections: true,
  })
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1');

  const handleCopyPrototypeLink = async () => {
    if (!effectivePrototypeUrl) return;
    try {
      await navigator.clipboard.writeText(effectivePrototypeUrl);
      setCopiedPrototypeLink(true);
      setTimeout(() => setCopiedPrototypeLink(false), 2200);
    } catch {
      setCopiedPrototypeLink(false);
    }
  };

  const handleCopyFullBriefing = async () => {
    try {
      if (!navigator?.clipboard?.writeText) return;
      await navigator.clipboard.writeText(cleanPlainBriefingText);
      setCopiedFullBriefing(true);
      setTimeout(() => setCopiedFullBriefing(false), 2400);
    } catch {
      setCopiedFullBriefing(false);
    }
  };

  const isBriefingSpeaking =
    safeSpeechState.activeId === briefingRespId && safeSpeechState.status === 'playing';
  const isBriefingPaused =
    safeSpeechState.activeId === briefingRespId && safeSpeechState.status === 'paused';
  const isAnySpeechPlaying = safeSpeechState.status === 'playing';
  const isAnySpeechPaused = safeSpeechState.status === 'paused';

  const overallStatus =
    report.overallMissionStatus ||
    (mission.tasks.some((t) => t.status === 'awaiting_approval')
      ? 'awaiting approval'
      : failedSteps > 0 && report.metrics.verifiedSteps === 0
      ? 'failed'
      : failedSteps > 0 || skippedSteps > 0 || websiteIncomplete
      ? 'partially completed'
      : 'completed');

  const userGoal = report.userGoal || mission.goal;
  const requirementsUnderstood = report.requirementsUnderstood || {
    outcome:
      mission.understanding?.intendedOutcome || `Deliver verifiable work for: ${mission.goal}`,
    constraints:
      mission.understanding?.resourceConstraints || [
        'Safe execution boundary; no fabricated details',
      ],
    missingInformation: mission.understanding?.missingInformation || [],
    userSuppliedDetails: mission.clarificationAnswers
      ? Object.entries(mission.clarificationAnswers).map(([q, a]) => `${q} -> ${a}`)
      : [],
  };
  const executionPlanSummary =
    report.executionPlanSummary ||
    mission.tasks.map((t) => ({
      id: t.id,
      title: t.title,
      stage: t.stage || t.phase,
      tool: t.tool,
      toolType: t.toolType,
      status: t.status,
    }));

  const realExecutedTasks = mission.tasks.filter(
    (t) => t.toolType === 'REAL' && t.status === 'completed'
  );
  const aiReasoningTasks = mission.tasks.filter(
    (t) => t.toolType === 'LLM_REASONING' && t.status === 'completed'
  );
  const simulatedTasks = mission.tasks.filter(
    (t) =>
      (t.toolType === 'SIMULATED' || t.simulated) &&
      (t.status === 'simulated' || t.status === 'completed')
  );
  const approvalGatedTasks = mission.tasks.filter((t) => t.requiresApproval);
  const awaitingPublishTask = mission.tasks.find(
    (t) =>
      (t.tool === 'site_publisher' || t.requiresApproval) &&
      (t.status === 'awaiting_approval' || t.approvalStatus === 'pending_approval')
  );
  const completedPublishTask = mission.tasks.find(
    (t) => t.tool === 'site_publisher' && (t.status === 'simulated' || t.status === 'completed')
  );
  const skippedPublishTask = mission.tasks.find(
    (t) => t.tool === 'site_publisher' && (t.status === 'skipped' || t.approvalStatus === 'rejected')
  );
  const failedTasks = mission.tasks.filter((t) => t.status === 'failed');

  const toolsActuallyUsed = report.toolsActuallyUsed || {
    realTools: Array.from(new Set(realExecutedTasks.map((t) => t.tool))),
    aiReasoning: aiReasoningTasks.map((t) => `${t.tool} (${t.title})`),
    simulatedTools: Array.from(new Set(simulatedTasks.map((t) => t.tool))),
  };

  const actionsCompleted =
    report.completedWorkSummary && report.completedWorkSummary.length > 0
      ? report.completedWorkSummary
      : mission.tasks.filter((t) => t.status === 'completed').map((t) => `[${t.toolType}] ${t.title}`);

  const verificationEvidenceList =
    report.verificationEvidenceList ||
    mission.tasks
      .filter((t) => t.status === 'completed' && t.verificationEvidence)
      .map((t) => `${t.tool}: ${t.verificationEvidence}`);

  const failuresOrLimitations =
    report.failuresOrLimitations || [
      ...(report.unresolvedIssues || []),
      ...(simulatedToolsRun > 0
        ? [
            'Simulated workflows ran inside a safe demo sandbox and did NOT execute real external actions.',
          ]
        : []),
    ];

  const itemsRequiringApproval =
    report.itemsRequiringApproval ||
    approvalGatedTasks.map((t) => ({
      stepTitle: t.title,
      tool: t.tool,
      reason: t.approvalReason || 'Operator approval required before external action.',
      approvalStatus: t.approvalStatus || 'pending_approval',
    }));

  const handleDownloadArtifact = (art: Artifact) => {
    const isHtml = art.format === 'html' || art.name.endsWith('.html');
    const mimeType = isHtml ? 'text/html' : art.format === 'json' ? 'application/json' : 'text/plain';
    const blob = new Blob([art.content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = art.name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadReport = () => {
    const reportMarkdown = `# PHOENIX MISSION DELIVERY & VERIFICATION REPORT
**Mission:** ${mission.title}
**Version:** v${mission.currentVersion || 1}
**Score:** ${report.satisfactionScore} / 100
**Date:** ${new Date().toISOString()}

---

## 1. USER'S GOAL
${userGoal}

## 2. REQUIREMENTS UNDERSTOOD
- **Intended Outcome:** ${requirementsUnderstood.outcome}
- **Constraints:** ${requirementsUnderstood.constraints.join('; ') || 'None specified'}
${requirementsUnderstood.userSuppliedDetails && requirementsUnderstood.userSuppliedDetails.length > 0 ? `- **User-Supplied Clarifications:**\n${requirementsUnderstood.userSuppliedDetails.map((d) => `  - ${d}`).join('\n')}` : ''}
${requirementsUnderstood.missingInformation.length > 0 ? `- **Missing / Placeholder Items:** ${requirementsUnderstood.missingInformation.join('; ')}` : ''}

## 3. EXECUTION PLAN
${executionPlanSummary.map((s, i) => `${i + 1}. **${s.title}** [${s.stage}] — Tool: \`${s.tool}\` (${s.toolType}) — Status: \`${s.status}\``).join('\n')}

## 4. TOOLS ACTUALLY USED
- **Real Backend Tools:** ${toolsActuallyUsed.realTools.join(', ') || 'None'}
- **AI Reasoning / Synthesis:** ${toolsActuallyUsed.aiReasoning.join(', ') || 'None'}
- **Simulated Tools (No Real External Action):** ${toolsActuallyUsed.simulatedTools.join(', ') || 'None'}

## 5. ACTIONS COMPLETED
${actionsCompleted.length > 0 ? actionsCompleted.map((c) => `- ${c}`).join('\n') : '- No steps completed.'}

## 6. VERIFICATION EVIDENCE
${verificationEvidenceList.length > 0 ? verificationEvidenceList.map((e) => `- ${e}`).join('\n') : '- No verification evidence recorded.'}

## 7. FAILURES OR LIMITATIONS
${failuresOrLimitations.length > 0 ? failuresOrLimitations.map((f) => `- ${f}`).join('\n') : '- None reported.'}

## 8. ITEMS REQUIRING USER APPROVAL
${itemsRequiringApproval.length > 0 ? itemsRequiringApproval.map((a) => `- **${a.stepTitle}** (${a.tool}) — Status: ${a.approvalStatus} — ${a.reason}`).join('\n') : '- None'}

## 9. FINAL DELIVERABLES
${report.verifiedArtifacts.length > 0 ? report.verifiedArtifacts.map((a) => `- **${a.title}** [${a.status}]: ${a.summary}`).join('\n') : '- None'}

## 10. OVERALL MISSION STATUS
**${overallStatus}**

---

### Executive Summary & Next Steps
${report.executiveSummary}

${report.humanRecommendations.map((rec, i) => `${i + 1}. ${rec}`).join('\n')}
`;

    const blob = new Blob([reportMarkdown], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `phoenix_delivery_${mission.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const celebrationDecision = evaluateMissionCelebration(mission, report);
  const isDemoExample = Boolean(report.isDemoExample || mission.understanding?.isDemoExample);
  const demoExampleLabel =
    report.exampleLabel || mission.understanding?.exampleLabel || 'Illustrative example';

  const getStatusBadge = (status: string) => {
    if (websiteIncomplete) {
      return (
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-amber-50 text-amber-900 border border-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>Incomplete · Website prototype missing</span>
        </span>
      );
    }
    switch (status) {
      case 'completed':
      case 'VERIFIED_SATISFIED':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>Verified &amp; Complete</span>
          </span>
        );
      case 'awaiting approval':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-amber-50 text-[#8B6608] border border-[#C89B2B]/50">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>Awaiting Publishing Approval</span>
          </span>
        );
      case 'partially completed':
      case 'CONDITIONALLY_VERIFIED':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-amber-50 text-[#8B6608] border border-[#C89B2B]/40">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Partially Completed</span>
          </span>
        );
      case 'PARTIAL_FAILURE':
      case 'failed':
      case 'FAILED_VALIDATION':
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-rose-50 text-rose-800 border border-rose-200">
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>Needs Attention</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium bg-neutral-100 text-neutral-800 border border-neutral-200">
            <ShieldCheck className="w-3.5 h-3.5 text-[#B48418] shrink-0" />
            <span>{overallStatus}</span>
          </span>
        );
    }
  };

  const scoreRingColor =
    overallStatus === 'failed' || report.satisfactionScore < 50
      ? '#E11D48'
      : overallStatus === 'partially completed' || overallStatus === 'awaiting approval' || websiteIncomplete
      ? '#C89B2B'
      : '#059669';

  const scrollToWebsiteSection = () => {
    const el = document.getElementById('phoenix-website-prototype-section');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // =========================================================================
  // EVERYDAY CLEAN, UNBOXED PLAIN-TEXT RESPONSE VIEW
  // =========================================================================
  if (!advancedMode) {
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

    const primaryProseMarkdown = cleanGroundedProseForDisplay(
      orderedDocs
        .filter((art) => {
          const isAuxiliaryRef = /country_indicators\.md|exchange_rates\.md/i.test(art.name);
          return !(isAuxiliaryRef && orderedDocs.length > 1);
        })
        .map((art) => stripOuterCodeFence(art.content.trim()))
        .filter(Boolean)
        .join('\n\n---\n\n'),
      { stripUrls: true, stripSourceSections: true }
    );
    const cleanedExecutiveSummary = report.executiveSummary
      ? cleanGroundedProseForDisplay(report.executiveSummary, {
          stripUrls: true,
          stripSourceSections: true,
        })
      : '';
    const hasVerifiedGrounding =
      (report.groundingSources && report.groundingSources.some((src) => isSafeHttpUrl(src.uri))) ||
      (mission.groundingSources && mission.groundingSources.some((src) => isSafeHttpUrl(src.uri)));

    const hasWebsiteArt = Boolean(inlineModel.websiteArtifact);
    const hasBudgetArt =
      inlineModel.costTables.length > 0 ||
      mission.artifacts.some((a) => /cost_estimates|financial_model|budget/i.test(a.name));
    const hasLaunchPlanArt =
      mission.artifacts.some((a) => /business_blueprint|launch_focus_plan/i.test(a.name)) ||
      Boolean(mission.selectedFocuses?.includes('launch_plan'));
    const hasStepGuideArt =
      mission.artifacts.some((a) => /step_by_step_guide/i.test(a.name)) ||
      Boolean(mission.selectedFocuses?.includes('step_guide'));
    const hasBusinessIdeaArt =
      mission.artifacts.some((a) => /business_idea_offer|business_blueprint/i.test(a.name)) ||
      Boolean(mission.selectedFocuses?.includes('business_idea'));

    const nextStepActions: Array<{
      id: string;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      instruction: string;
    }> = [];

    if (!hasWebsiteArt) {
      nextStepActions.push({
        id: 'unboxed-next-website',
        label: 'Build a Website for This Idea',
        icon: Globe,
        instruction:
          'Build a clean, responsive starter website prototype for this business using the existing mission context, pricing, and offer details.',
      });
    }
    if (!hasBudgetArt) {
      nextStepActions.push({
        id: 'unboxed-next-budget',
        label: 'Estimate Startup Budget',
        icon: Calculator,
        instruction:
          'Estimate startup budget, realistic unit pricing tiers, and monthly break-even targets in local currency (with financial_model.csv) for this business.',
      });
    }
    if (!hasLaunchPlanArt) {
      nextStepActions.push({
        id: 'unboxed-next-plan',
        label: 'Where to Focus First',
        icon: Compass,
        instruction:
          'Show me where to focus first with a practical, prioritized 30-day launch plan tailored to this project.',
      });
    }
    if (!hasStepGuideArt) {
      nextStepActions.push({
        id: 'unboxed-next-guide',
        label: 'Coach Me Step-by-Step',
        icon: ListChecks,
        instruction:
          'Coach me step-by-step with an easy beginner-friendly week-by-week checklist based on what we already built.',
      });
    }
    if (!hasBusinessIdeaArt && hasWebsiteArt) {
      nextStepActions.push({
        id: 'unboxed-next-idea',
        label: 'Develop Business Idea & Offer',
        icon: Lightbulb,
        instruction:
          'Develop a focused business idea brief, ideal customer profile, and core offer complementing this website.',
      });
    }

    return (
      <div className="max-w-3xl mx-auto py-2 sm:py-4 space-y-6">
        <GoogleBusinessConnectCard
          isOpen={isGoogleConnectOpen}
          onClose={() => setIsGoogleConnectOpen(false)}
          idToken={idToken}
          initialValues={{
            businessName: mission.businessProfile?.businessName,
            businessType: mission.businessProfile?.businessType,
            addressOrServiceArea:
              mission.businessProfile?.city && mission.businessProfile?.country
                ? `${mission.businessProfile.city}, ${mission.businessProfile.country}`
                : undefined,
            websiteUrl: effectivePrototypeUrl,
          }}
        />

        {/* 1. Open User Prompt Header */}
        <header className="space-y-2 pb-4 border-b border-neutral-200/80">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-neutral-700">Your request</span>
              {isDemoExample && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[#8B6608] font-medium">{demoExampleLabel}</span>
                </>
              )}
              {mission.currentVersion && mission.currentVersion > 1 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">v{mission.currentVersion}</span>
                </>
              )}
            </div>
            <div className="flex items-center gap-3">
              {onToggleAdvancedMode && (
                <button
                  type="button"
                  onClick={onToggleAdvancedMode}
                  className="text-xs font-medium text-neutral-500 hover:text-neutral-900 cursor-pointer"
                >
                  Inspect details
                </button>
              )}
              <button
                type="button"
                onClick={onRerun}
                className="text-xs font-medium text-neutral-600 hover:text-neutral-950 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Run again</span>
              </button>
            </div>
          </div>

          <h1 className="font-editorial text-lg sm:text-xl font-semibold text-neutral-950 leading-snug">
            {userGoal}
          </h1>

          {mission.businessProfile && (
            <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
              {mission.businessProfile.city}, {mission.businessProfile.country} ({inlineModel.currency.code}) · Budget:{' '}
              {mission.businessProfile.budget} {inlineModel.currency.code} · {mission.businessProfile.timeline}
            </p>
          )}

          {mission.attachments && mission.attachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600 pt-0.5">
              <Paperclip className="w-3.5 h-3.5 text-[#B48418]" />
              <span>Attached: {mission.attachments.map((a) => a.name).join(', ')}</span>
            </div>
          )}
        </header>

        {/* 2. Open, Unboxed Executive Response Directly on Screen */}
        <article
          data-testid="executive-briefing-card"
          className="space-y-5"
        >
          {hasVerifiedGrounding && (
            <div>
              <SourceLabel kind="Verified information" surface="light" compact />
            </div>
          )}
          {cleanedExecutiveSummary && (
            <div className="space-y-2">
              <h2 className="font-editorial text-lg sm:text-xl font-bold text-neutral-950 tracking-tight">
                {mission.title || 'Summary'}
              </h2>
              <p className="text-[15px] sm:text-base text-neutral-800 leading-[1.7] max-w-[68ch]">
                {renderCleanInlineFormattedText(cleanedExecutiveSummary)}
              </p>
            </div>
          )}

          {primaryProseMarkdown ? (
            <div className="pt-2 border-t border-neutral-200/70">
              <UnboxedProse content={primaryProseMarkdown} />
            </div>
          ) : (
            inlineModel.costTables.length > 0 && (
              <div className="space-y-6 pt-2 border-t border-neutral-200/70">
                {inlineModel.costTables.map((tbl) => (
                  <div key={tbl.id} className="space-y-2">
                    <h3 className="font-editorial text-lg font-bold text-neutral-950">
                      {tbl.title}
                    </h3>
                    <div className="overflow-x-auto py-1">
                      <table className="w-full min-w-[420px] text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-neutral-300">
                            {tbl.headers.map((header, hIdx) => (
                              <th
                                key={hIdx}
                                className="py-2 pr-4 text-xs font-semibold text-neutral-600 uppercase tracking-wide"
                              >
                                {header}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-200/80 text-neutral-800">
                          {tbl.rows.map((row, rIdx) => (
                            <tr key={rIdx}>
                              {row.cells.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className={`py-2.5 pr-4 align-top ${
                                    cIdx === 0 ? 'font-medium text-neutral-950' : ''
                                  }`}
                                >
                                  {renderCleanInlineFormattedText(cell)}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )
          )}

          {/* Inline Approval Gate if Website Preview Awaits Confirmation */}
          {awaitingPublishTask && (
            <div
              data-testid="approval-gate-card"
              className="py-4 border-y border-[#C89B2B]/50 space-y-3"
            >
              <div className="space-y-1">
                <div className="text-xs font-semibold text-[#8B6608]">
                  Ready to finalize your preview?
                </div>
                <p className="text-sm text-neutral-700 leading-relaxed max-w-[68ch]">
                  {awaitingPublishTask.approvalReason ||
                    'Your starter website preview is ready locally. Confirm to finalize your private preview link, or skip publishing for now.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {onApproveTask && (
                  <button
                    type="button"
                    onClick={() => onApproveTask(awaitingPublishTask.id)}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[#D4AF37]" />
                    <span>
                      {awaitingPublishTask.simulated
                        ? 'Approve & Finalize Preview'
                        : 'Publish / Approve Preview'}
                    </span>
                  </button>
                )}
                {onRejectTask && (
                  <button
                    type="button"
                    onClick={() => onRejectTask(awaitingPublishTask.id)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs sm:text-sm font-medium text-neutral-800 cursor-pointer"
                  >
                    Skip Publishing
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 3. Live Starter Website Preview Inline (when applicable) */}
          {(missionExpectsWebsite(mission) || inlineModel.websiteArtifact) && (
            <section
              id="phoenix-website-prototype-section"
              data-testid="live-starter-website-card"
              className="pt-4 border-t border-neutral-200/80 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-editorial text-lg font-bold text-neutral-950">
                    Your Live Starter Website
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

                {websiteReady && inlineModel.websiteArtifact && (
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
                          <span>Open Live Preview</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyPrototypeLink()}
                          className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          {copiedPrototypeLink ? (
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedPrototypeLink ? 'Link Copied' : 'Copy Website Link'}</span>
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setIsFullscreenPreview(true)}
                      className="min-h-[40px] px-3 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Maximize2 className="w-3.5 h-3.5 text-[#B48418]" />
                      <span>Full Screen</span>
                    </button>
                  </div>
                )}
              </div>

              {websiteReady && inlineModel.websiteArtifact ? (
                <>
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
                        title={`Live preview of ${inlineModel.websiteArtifact.name}`}
                        srcDoc={normalizePrototypeAssetsForOrigin(
                          inlineModel.websiteArtifact.content,
                          typeof window !== 'undefined' ? window.location.origin : ''
                        )}
                        sandbox="allow-scripts"
                        className="w-full h-[420px] bg-white border-0"
                      />
                    </div>
                  </div>

                  {onContinueMission && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {ONE_CLICK_REFINEMENT_CHIPS.map((chip) => (
                        <button
                          key={`report-unboxed-chip-${chip.id}`}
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
                </>
              ) : (
                <div className="py-4 space-y-3">
                  <p className="text-sm text-neutral-700 leading-relaxed">
                    Your website preview isn&apos;t ready yet, while your text plan above is saved.
                  </p>
                  {onRetryWebsitePrototype && (
                    <button
                      type="button"
                      disabled={isRetryingWebsite}
                      onClick={() => void onRetryWebsitePrototype()}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-4 h-4 text-[#D4AF37] ${isRetryingWebsite ? 'animate-spin' : ''}`}
                      />
                      <span>{isRetryingWebsite ? 'Building preview...' : 'Try Again'}</span>
                    </button>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 4. Inline Images (if user uploaded or generated) */}
          {inlineModel.inlineImages.length > 0 && (
            <section className="pt-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {inlineModel.inlineImages.map((img) => (
                  <figure
                    key={img.id}
                    className="rounded-xl overflow-hidden border border-neutral-200 bg-white flex flex-col"
                  >
                    <img
                      src={img.src}
                      alt={img.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain max-h-72"
                    />
                    <figcaption className="px-3 py-2 text-xs text-neutral-600 border-t border-neutral-100 flex justify-between gap-2">
                      <span className="truncate">{img.name}</span>
                      <span className="shrink-0">{img.label}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {/* 5. Recommended Next Steps (Open Unboxed Numbered List) */}
          {report.humanRecommendations.length > 0 && (
            <section className="pt-4 border-t border-neutral-200/70 space-y-2.5">
              <h3 className="font-editorial text-lg font-bold text-neutral-950">
                Recommended Next Steps
              </h3>
              <ol className="space-y-2 text-[15px] sm:text-base text-neutral-800 leading-[1.65] max-w-[68ch] pl-1">
                {report.humanRecommendations.map((rec, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span className="font-semibold text-[#8B6608] tabular-nums shrink-0 select-none">
                      {idx + 1}.
                    </span>
                    <span className="min-w-0 flex-1">{renderCleanInlineFormattedText(rec)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* 6. Sources (Compact Clickable Titles Footer) */}
          {report.groundingSources && report.groundingSources.length > 0 && (
            <div className="pt-2 space-y-1.5 text-xs text-neutral-600">
              <div className="font-medium text-neutral-700">Sources:</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                {report.groundingSources
                  .filter((src) => isSafeHttpUrl(src.uri))
                  .map((src, idx) => (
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
        </article>

        {/* 7. Simple Bottom Action Bar: Listen, Copy, React, Bundle + Next Steps */}
        <div
          data-testid="client-briefing-action-bar"
          className="pt-4 border-t border-neutral-200 space-y-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            {!safeSpeechState.supported ? (
              <button
                type="button"
                disabled
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-neutral-200 text-neutral-400 text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-not-allowed whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4" />
                <span>Listen</span>
              </button>
            ) : isBriefingSpeaking || isAnySpeechPlaying ? (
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
            ) : isBriefingPaused || isAnySpeechPaused ? (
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
                data-testid="listen-briefing-btn"
                onClick={() => {
                  if (onSpeak) {
                    onSpeak(briefingRespId, cleanPlainBriefingText, 'Executive Briefing');
                  } else {
                    onSpeakSequence?.();
                  }
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-900 text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4 text-[#B48418]" />
                <span>Listen</span>
              </button>
            )}

            <button
              type="button"
              data-testid="copy-full-response-btn"
              onClick={() => void handleCopyFullBriefing()}
              className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap transition-colors ${
                copiedFullBriefing
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                  : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-900'
              }`}
            >
              {copiedFullBriefing ? (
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

            {onRateResponse && (
              <div className="flex items-center gap-1.5" role="group" aria-label="Rate this response">
                <button
                  type="button"
                  onClick={() =>
                    onRateResponse(
                      briefingRespId,
                      mission.responseFeedback?.[briefingRespId]?.rating === 'up' ? null : 'up',
                      mission.title,
                      report.executiveSummary.slice(0, 140)
                    )
                  }
                  aria-pressed={mission.responseFeedback?.[briefingRespId]?.rating === 'up'}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    mission.responseFeedback?.[briefingRespId]?.rating === 'up'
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
                      briefingRespId,
                      mission.responseFeedback?.[briefingRespId]?.rating === 'down' ? null : 'down',
                      mission.title,
                      report.executiveSummary.slice(0, 140)
                    )
                  }
                  aria-pressed={mission.responseFeedback?.[briefingRespId]?.rating === 'down'}
                  className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer ${
                    mission.responseFeedback?.[briefingRespId]?.rating === 'down'
                      ? 'bg-rose-50 border-rose-300 text-rose-700'
                      : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-700'
                  }`}
                  title="Needs work"
                >
                  <ThumbsDown className="w-4 h-4" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              {mission.artifacts.length > 0 && (
                <button
                  type="button"
                  data-testid="download-launch-bundle-report-top"
                  onClick={() => downloadFullLaunchBundle(mission)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-900 text-xs sm:text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Package className="w-4 h-4 text-[#B48418]" />
                  <span>Download Bundle (.zip)</span>
                </button>
              )}
              <button
                type="button"
                data-testid="download-report-btn"
                onClick={handleDownloadReport}
                className="min-h-[44px] px-3 py-2 rounded-xl text-neutral-600 hover:text-neutral-950 hover:bg-neutral-100 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Save (.md)</span>
              </button>
            </div>
          </div>

          {/* Contextual Next-Step Actions + Inline Follow-Up */}
          {onContinueMission && (
            <div data-testid="smart-next-step-suggestions" className="space-y-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                {nextStepActions.map((act) => {
                  const Icon = act.icon;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      disabled={isContinuing}
                      onClick={() => void onContinueMission(act.instruction, 'add')}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      <Icon className="w-3.5 h-3.5 text-[#B48418]" />
                      <span>{act.label}</span>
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

                <button
                  type="button"
                  onClick={onForkGoal}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-medium text-neutral-600 hover:text-neutral-950 cursor-pointer whitespace-nowrap"
                >
                  New Mission
                </button>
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

          <AiDisclaimerFooter className="pt-2 px-2" />
        </div>

        {/* Full Screen Website Prototype Overlay */}
        {isFullscreenPreview && inlineModel.websiteArtifact && (
          <div
            className="fixed inset-0 z-50 bg-neutral-950/60 backdrop-blur-xs flex flex-col"
            onClick={() => setIsFullscreenPreview(false)}
          >
            <div
              className="bg-white flex-1 flex flex-col m-0 sm:m-4 sm:rounded-2xl overflow-hidden border border-neutral-200 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 bg-white border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs sm:text-sm font-bold text-neutral-950">
                  {inlineModel.websiteArtifact.name}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadArtifact(inlineModel.websiteArtifact!)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Download</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsFullscreenPreview(false)}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 text-xs font-medium flex items-center gap-1 cursor-pointer"
                    aria-label="Close full screen preview"
                  >
                    <X className="w-4 h-4" />
                    <span>Close</span>
                  </button>
                </div>
              </div>
              <iframe
                title={`Full screen prototype preview — ${inlineModel.websiteArtifact.name}`}
                srcDoc={normalizePrototypeAssetsForOrigin(
                  inlineModel.websiteArtifact.content,
                  typeof window !== 'undefined' ? window.location.origin : ''
                )}
                sandbox="allow-scripts"
                className="w-full flex-1 border-0 bg-white"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto py-2">
      {/* Truthful Celebration / Incomplete Banner */}
      <SuccessCelebrationBanner
        decision={celebrationDecision}
        animationsEnabled={animationsEnabled}
        artifactCount={mission.artifacts.length}
        primaryActionLabel={
          websiteIncomplete
            ? 'Go to Website Prototype'
            : websiteReady
            ? 'Jump to Website Preview'
            : undefined
        }
        onPrimaryAction={
          websiteIncomplete || websiteReady ? scrollToWebsiteSection : undefined
        }
      />

      {/* Top-Level Proof & Sources Scorecard */}
      <ProofSourcesScorecard mission={mission} report={report} />

      {/* MAIN CONVERSATIONAL EXECUTIVE BRIEFING CARD */}
      <article
        data-testid="executive-briefing-card"
        className="bg-white border border-neutral-200 rounded-2xl shadow-xs overflow-hidden"
      >
        {/* Conversational AI Assistant Briefing Header */}
        <header className="px-5 sm:px-8 py-5 bg-neutral-50/75 border-b border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="shrink-0 mt-0.5">
              <PhoenixEmblem size="sm" surface="light" />
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-600">
                <span className="font-semibold text-neutral-950">PHOENIX Executive Briefing</span>
                <span aria-hidden="true">·</span>
                <span>
                  {overallStatus === 'completed'
                    ? 'Verified & Complete'
                    : overallStatus === 'awaiting approval'
                    ? 'Awaiting Publishing Approval'
                    : overallStatus}
                </span>
                {mission.currentVersion && mission.currentVersion > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">v{mission.currentVersion}</span>
                  </>
                )}
                {isDemoExample && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#8B6608] font-medium">{demoExampleLabel}</span>
                  </>
                )}
              </div>
              <h2
                className="font-editorial text-xl sm:text-2xl font-bold text-neutral-950 leading-tight"
                style={{ textWrap: 'balance' }}
              >
                {mission.title}
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0 self-start sm:self-center">
            {getStatusBadge(overallStatus)}
            {advancedMode && (
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white border border-neutral-200">
                <span className="text-xs font-bold text-neutral-950 tabular-nums font-mono">
                  {report.satisfactionScore}%
                </span>
                <span className="text-[10px] font-mono uppercase text-neutral-500">Evidence</span>
              </div>
            )}
          </div>
        </header>

        {/* Continuous Conversational Briefing Body */}
        <div className="p-5 sm:p-8 space-y-8">
          {/* Opening Executive Takeaway Callout */}
          <div className="space-y-4">
            <div
              className={`p-4 sm:p-5 rounded-xl border transition-colors space-y-2.5 ${
                isBriefingSpeaking
                  ? 'bg-amber-50 border-[#C89B2B]'
                  : 'bg-amber-50/70 border-amber-200'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                  Executive Takeaway
                </span>
                {mission.businessProfile?.assumedFields &&
                  mission.businessProfile.assumedFields.length > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 text-[11px] font-medium">
                      <TrendingUp className="w-3 h-3 shrink-0" />
                      <span>Includes Estimated projection starter defaults</span>
                    </span>
                  )}
              </div>
              <p className="text-sm sm:text-[15px] text-neutral-900 leading-relaxed max-w-[74ch]">
                {renderInlineFormattedText(report.executiveSummary)}
              </p>
            </div>

            {mission.businessProfile && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <span className="text-[11px] text-neutral-500 block">Location &amp; Currency</span>
                  <span className="font-semibold text-neutral-950">
                    {mission.businessProfile.city}, {mission.businessProfile.country} (
                    {inlineModel.currency.code})
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <span className="text-[11px] text-neutral-500 block">Starting Budget</span>
                  <span className="font-semibold text-neutral-950 tabular-nums">
                    {mission.businessProfile.budget} {inlineModel.currency.code}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <span className="text-[11px] text-neutral-500 block">Target Customers</span>
                  <span className="font-semibold text-neutral-950 line-clamp-1">
                    {mission.businessProfile.targetCustomers}
                  </span>
                </div>
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200">
                  <span className="text-[11px] text-neutral-500 block">Launch Timeline</span>
                  <span className="font-semibold text-neutral-950">
                    {mission.businessProfile.timeline}
                  </span>
                </div>
              </div>
            )}

            {(websiteIncomplete || simulatedToolsRun > 0 || failedSteps > 0 || skippedSteps > 0 || awaitingPublishTask) && (
              <div className="p-3.5 rounded-xl bg-sky-50/75 border border-sky-200 text-xs sm:text-sm text-sky-950 leading-relaxed">
                <strong className="font-semibold">Status note:</strong>{' '}
                {websiteIncomplete
                  ? 'The website prototype step is incomplete — scroll to Your Live Starter Website below and click Try Again to generate it.'
                  : awaitingPublishTask
                  ? 'Your starter website is ready as a local preview. Use Approve & Finalize Preview inside Your Live Starter Website below to confirm.'
                  : report.environmentNote}
              </div>
            )}
          </div>

          {/* 1. SYNTHESIZED BUSINESS PLAN & STRATEGY */}
          {inlineModel.blueprintSections.length > 0 && (
            <section className="pt-7 border-t border-neutral-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                    Business Plan &amp; Execution Strategy
                  </span>
                  <h3 className="font-editorial font-bold text-lg sm:text-xl text-neutral-950">
                    {inlineModel.blueprintTitle || 'Complete Business Plan & Launch Roadmap'}
                  </h3>
                </div>
                <ProvenanceBadge label={inlineModel.blueprintLabel} />
              </div>

              <ReadableSectionsList
                sections={inlineModel.blueprintSections}
                skipTableTitles={costTableTitles}
              />
            </section>
          )}

          {/* 2. MARKET INSIGHTS & SUPPORTING ANALYSIS */}
          {inlineModel.extraDeliverables.length > 0 && (
            <section className="pt-7 border-t border-neutral-200 space-y-6">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                  Market Insights &amp; Supporting Analysis
                </span>
                <h3 className="font-editorial font-bold text-lg sm:text-xl text-neutral-950">
                  Research Findings &amp; Local Market Context
                </h3>
              </div>

              <div className="space-y-6">
                {inlineModel.extraDeliverables.map((extra) => (
                  <div
                    key={extra.id}
                    className="pt-5 border-t border-neutral-200 first:pt-0 first:border-t-0 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold text-base text-neutral-950">{extra.title}</h4>
                      <ProvenanceBadge label={extra.label} />
                    </div>
                    <ReadableSectionsList
                      sections={extra.sections}
                      skipTableTitles={costTableTitles}
                    />
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 3. FINANCIAL BREAKDOWN & CALCULATOR-VERIFIED TABLES */}
          {inlineModel.costTables.length > 0 && (
            <section className="pt-7 border-t border-neutral-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                    Financial Breakdown &amp; Break-Even Model
                  </span>
                  <h3 className="font-editorial font-bold text-lg sm:text-xl text-neutral-950">
                    Startup Costs, Pricing Tiers &amp; Unit Economics ({inlineModel.currency.code})
                  </h3>
                </div>

                {inlineModel.currency.rateNote && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-700 bg-neutral-50 border border-neutral-200 px-3 py-1.5 rounded-xl">
                    <ProvenanceBadge label={inlineModel.currency.rateLabel || 'Verified'} />
                    <span className="font-mono tabular-nums">{inlineModel.currency.rateNote}</span>
                    {inlineModel.currency.updateDate && (
                      <span className="text-neutral-500">({inlineModel.currency.updateDate})</span>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-4">
                {inlineModel.costTables.map((tbl) => (
                  <CostPricingTableCard
                    key={tbl.id}
                    table={tbl}
                    currencyCode={inlineModel.currency.code}
                  />
                ))}
              </div>

              {inlineModel.currency.creditLine && (
                <p className="text-xs text-neutral-600">
                  {inlineModel.currency.creditLine}
                </p>
              )}
            </section>
          )}

          {/* 4. PROMINENT 'YOUR LIVE STARTER WEBSITE' CARD DIRECTLY INSIDE RESPONSE */}
          {(missionExpectsWebsite(mission) || inlineModel.websiteArtifact) && (
            <section
              id="phoenix-website-prototype-section"
              data-testid="live-starter-website-card"
              className="pt-7 border-t border-neutral-200 space-y-4"
            >
              <div className="rounded-2xl border border-[#C89B2B]/55 bg-neutral-50/70 overflow-hidden">
                {/* Featured Header & Quick Link Actions */}
                <div className="p-4 sm:p-5 bg-white border-b border-neutral-200 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
                          <Globe className="w-3.5 h-3.5" />
                        </span>
                        <h3 className="font-editorial font-bold text-lg text-neutral-950">
                          Your Live Starter Website
                        </h3>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/40 text-[#8B6608] text-[11px] font-medium">
                          {awaitingPublishTask
                            ? 'Awaiting preview confirmation'
                            : completedPublishTask
                            ? 'Local preview finalized'
                            : 'Local prototype preview'}
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-neutral-600">
                        Interactive starter website tailored to your business. Hosted as a safe local preview until you publish externally.
                      </p>
                    </div>

                    {websiteReady && inlineModel.websiteArtifact && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {effectivePrototypeUrl && (
                          <>
                            <a
                              href={effectivePrototypeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>Open Live Preview</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => void handleCopyPrototypeLink()}
                              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              {copiedPrototypeLink ? (
                                <>
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                  <span className="text-emerald-700">Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5 text-neutral-500" />
                                  <span>Copy Website Link</span>
                                </>
                              )}
                            </button>
                          </>
                        )}

                        {awaitingPublishTask && onApproveTask && (
                          <button
                            type="button"
                            onClick={() => onApproveTask(awaitingPublishTask.id)}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5 text-[#D4AF37]" />
                            <span>
                              {awaitingPublishTask.simulated
                                ? 'Approve & Finalize Preview'
                                : 'Publish / Approve Preview'}
                            </span>
                          </button>
                        )}

                        {awaitingPublishTask && onRejectTask && (
                          <button
                            type="button"
                            onClick={() => onRejectTask(awaitingPublishTask.id)}
                            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <SkipForward className="w-3.5 h-3.5 text-neutral-500" />
                            <span>Skip Publishing</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Clickable Live Preview URL + Viewport Switcher Row */}
                  {websiteReady && inlineModel.websiteArtifact && (
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-200">
                      {effectivePrototypeUrl ? (
                        <a
                          href={effectivePrototypeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-mono text-emerald-800 hover:text-emerald-950 underline underline-offset-2 truncate max-w-full sm:max-w-md inline-flex items-center gap-1.5"
                        >
                          <span>{effectivePrototypeUrl}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ) : (
                        <span className="text-xs text-neutral-500">Sandboxed preview active</span>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center bg-neutral-100 border border-neutral-200 rounded-lg p-0.5">
                          <button
                            type="button"
                            onClick={() => setPreviewViewport('desktop')}
                            className={`min-h-[32px] px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                              previewViewport === 'desktop'
                                ? 'bg-neutral-950 text-white'
                                : 'text-neutral-600 hover:text-neutral-950'
                            }`}
                            aria-label="Desktop (1280px) preview width"
                          >
                            <Monitor className="w-3.5 h-3.5" />
                            <span>Desktop (1280px)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewViewport('tablet')}
                            className={`min-h-[32px] px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                              previewViewport === 'tablet'
                                ? 'bg-neutral-950 text-white'
                                : 'text-neutral-600 hover:text-neutral-950'
                            }`}
                            aria-label="Tablet (768px) preview width"
                          >
                            <Tablet className="w-3.5 h-3.5" />
                            <span>Tablet (768px)</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewViewport('mobile')}
                            className={`min-h-[32px] px-2.5 py-1 rounded text-xs font-medium flex items-center gap-1 cursor-pointer ${
                              previewViewport === 'mobile'
                                ? 'bg-neutral-950 text-white'
                                : 'text-neutral-600 hover:text-neutral-950'
                            }`}
                            aria-label="Mobile (375px) preview width"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>Mobile (375px)</span>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => setIsFullscreenPreview(true)}
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <Maximize2 className="w-3.5 h-3.5 text-[#B48418]" />
                          <span>Full Screen</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Live Sandboxed Preview Frame */}
                {websiteReady && inlineModel.websiteArtifact ? (
                  <div className="bg-neutral-100 p-2 sm:p-4 flex justify-center overflow-x-auto">
                    <div
                      className={`bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-xs transition-all duration-200 ${
                        previewViewport === 'mobile'
                          ? 'w-[375px] max-w-full'
                          : previewViewport === 'tablet'
                          ? 'w-[768px] max-w-full'
                          : 'w-full max-w-[1280px]'
                      }`}
                    >
                      <iframe
                        title={`Prototype preview, not published — ${inlineModel.websiteArtifact.name}`}
                        srcDoc={normalizePrototypeAssetsForOrigin(
                          inlineModel.websiteArtifact.content,
                          typeof window !== 'undefined' ? window.location.origin : ''
                        )}
                        sandbox="allow-scripts"
                        className="w-full h-[460px] sm:h-[540px] border-0 bg-white"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-6 sm:p-8 text-center space-y-4 bg-white">
                    <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-[#B48418] mx-auto flex items-center justify-center">
                      <AlertTriangle className="w-6 h-6" />
                    </div>
                    <div className="space-y-1.5 max-w-md mx-auto">
                      <h4 className="font-editorial font-bold text-base sm:text-lg text-neutral-950">
                        The website preview isn&apos;t ready yet
                      </h4>
                      <p className="text-sm text-neutral-600 leading-relaxed">
                        Your business plan and financial breakdown are saved above, and the website prototype step is incomplete.
                      </p>
                    </div>
                    {onRetryWebsitePrototype && (
                      <button
                        type="button"
                        disabled={isRetryingWebsite}
                        onClick={() => void onRetryWebsitePrototype()}
                        className="min-h-[44px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className={`w-4 h-4 text-[#D4AF37] ${isRetryingWebsite ? 'animate-spin' : ''}`} />
                        <span>{isRetryingWebsite ? 'Building preview...' : 'Try Again'}</span>
                      </button>
                    )}
                  </div>
                )}

                {completedPublishTask && !awaitingPublishTask && (
                  <div className="px-4 sm:px-5 py-3 bg-emerald-50/75 border-t border-emerald-200 text-xs text-emerald-950 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Preview status:</strong>{' '}
                      {isResolvedSitePublisherTask(completedPublishTask)
                        ? 'Local preview finalized cleanly — share or test using the link above (external domain publishing still requires hosting).'
                        : 'Preview draft created safely — external publishing was NOT completed.'}
                    </span>
                  </div>
                )}

                {skippedPublishTask && !awaitingPublishTask && (
                  <div className="px-4 sm:px-5 py-3 bg-neutral-50 border-t border-neutral-200 text-xs text-neutral-700">
                    <strong>Preview status:</strong> External publishing skipped — local prototype preview kept ready above.
                  </div>
                )}
              </div>
            </section>
          )}

          {/* 5. INLINE IMAGES (WHEN PRESENT) */}
          {inlineModel.inlineImages.length > 0 && (
            <section className="pt-7 border-t border-neutral-200 space-y-4">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                  Visuals &amp; Media
                </span>
                <h3 className="font-editorial font-bold text-lg text-neutral-950 flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-[#B48418]" />
                  <span>Images ({inlineModel.inlineImages.length})</span>
                </h3>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {inlineModel.inlineImages.map((img) => (
                  <figure
                    key={img.id}
                    className="rounded-xl overflow-hidden border border-neutral-200 bg-neutral-50 flex flex-col"
                  >
                    <div className="bg-white flex items-center justify-center max-h-80 overflow-hidden">
                      <img
                        src={img.src}
                        alt={img.name}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-contain max-h-80"
                      />
                    </div>
                    <figcaption className="px-3.5 py-2.5 border-t border-neutral-200 flex items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-neutral-900 truncate">{img.name}</span>
                      <span className="text-neutral-600 font-medium shrink-0">{img.label}</span>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </section>
          )}

          {/* 6. RECOMMENDED ACTION STEPS */}
          {report.humanRecommendations.length > 0 && (
            <section className="pt-7 border-t border-neutral-200 space-y-3">
              <div className="space-y-0.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#8B6608]">
                  Action Steps
                </span>
                <h3 className="font-editorial font-bold text-lg text-neutral-950">
                  Recommended Next Steps
                </h3>
              </div>
              <ol className="space-y-2.5 text-sm sm:text-[15px] text-neutral-800 leading-relaxed max-w-[74ch]">
                {report.humanRecommendations.map((rec, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-3 p-3.5 rounded-xl bg-neutral-50 border border-neutral-200"
                  >
                    <span className="font-mono text-xs font-bold text-[#8B6608] bg-amber-50 border border-amber-200 rounded px-2 py-0.5 shrink-0 mt-0.5 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">{renderInlineFormattedText(rec)}</span>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* 7. CLICKABLE WEB SOURCES CHECKED */}
          {report.groundingSources && report.groundingSources.length > 0 && (
            <section className="pt-6 border-t border-neutral-200 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-700 flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-[#B48418]" />
                <span>Sources Checked Online ({report.groundingSources.length})</span>
              </h3>
              <div className="flex flex-wrap gap-2">
                {report.groundingSources
                  .filter((src) => isSafeHttpUrl(src.uri))
                  .map((src, idx) => (
                    <a
                      key={`${src.uri}-${idx}`}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-neutral-50 hover:bg-white border border-neutral-200 hover:border-[#C89B2B]/60 text-xs text-neutral-800 transition-colors"
                    >
                      <span className="truncate max-w-[260px]">{src.title || src.uri}</span>
                      <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#B48418]" />
                    </a>
                  ))}
              </div>
            </section>
          )}
        </div>
      </article>

      {/* CLIENT ACTION BAR DIRECTLY UNDER THE EXECUTIVE BRIEFING (LISTEN, COPY, DOWNLOAD) */}
      <div
        data-testid="client-briefing-action-bar"
        className="bg-neutral-50 border border-neutral-200 rounded-2xl p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-xs"
      >
        <div className="flex flex-wrap items-center gap-2">
          {/* Listen / Pause / Resume / Stop Audio (window.speechSynthesis) */}
          {!safeSpeechState.supported ? (
            <button
              type="button"
              disabled
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-neutral-200 text-neutral-400 text-xs font-medium inline-flex items-center gap-1.5 cursor-not-allowed whitespace-nowrap"
            >
              <Volume2 className="w-4 h-4" />
              <span>Audio unavailable</span>
            </button>
          ) : isBriefingSpeaking || isAnySpeechPlaying ? (
            <>
              <button
                type="button"
                onClick={() => onPauseSpeech?.()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-50 border border-[#C89B2B] text-[#8B6608] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Pause className="w-4 h-4" />
                <span>Pause Audio</span>
              </button>
              <button
                type="button"
                onClick={() => onStopSpeech?.()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-neutral-300 hover:border-rose-300 text-neutral-800 hover:text-rose-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            </>
          ) : isBriefingPaused || isAnySpeechPaused ? (
            <>
              <button
                type="button"
                onClick={() => onResumeSpeech?.()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-50 border border-[#C89B2B] text-[#8B6608] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4" />
                <span>Resume Audio</span>
              </button>
              <button
                type="button"
                onClick={() => onStopSpeech?.()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-rose-50 border border-neutral-300 hover:border-rose-300 text-neutral-800 hover:text-rose-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              data-testid="listen-briefing-btn"
              onClick={() => {
                if (onSpeak) {
                  onSpeak(briefingRespId, fullBriefingText, 'Executive Briefing');
                } else {
                  onSpeakSequence?.();
                }
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-white hover:bg-amber-50/60 border border-neutral-300 hover:border-[#C89B2B] text-neutral-900 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Volume2 className="w-4 h-4 text-[#B48418]" />
              <span>Listen / Audio Briefing</span>
            </button>
          )}

          {/* Copy Full Response */}
          <button
            type="button"
            data-testid="copy-full-response-btn"
            onClick={() => void handleCopyFullBriefing()}
            className={`min-h-[40px] px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
              copiedFullBriefing
                ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                : 'bg-white hover:bg-neutral-100 border-neutral-300 text-neutral-900'
            }`}
          >
            {copiedFullBriefing ? (
              <>
                <Check className="w-4 h-4 text-emerald-600" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-neutral-600" />
                <span>Copy Full Response</span>
              </>
            )}
          </button>

          {/* Download Launch Bundle (.zip) */}
          {mission.artifacts.length > 0 && (
            <button
              type="button"
              data-testid="download-launch-bundle-report-top"
              onClick={() => downloadFullLaunchBundle(mission)}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Package className="w-4 h-4 text-[#D4AF37]" />
              <span>Download Launch Bundle (.zip)</span>
            </button>
          )}

          {/* Download Report (.md) */}
          <button
            type="button"
            data-testid="download-report-btn"
            onClick={handleDownloadReport}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-4 h-4 text-[#B48418]" />
            <span>Download Report</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {(isBriefingSpeaking || isAnySpeechPlaying || isBriefingPaused || isAnySpeechPaused) && (
            <span className="text-xs font-medium text-[#8B6608] mr-1">
              {isBriefingPaused || isAnySpeechPaused ? 'Audio paused' : 'Speaking aloud...'}
            </span>
          )}
          {onRateResponse && (
            <div className="flex items-center gap-1" role="group" aria-label="Rate briefing">
              <button
                type="button"
                onClick={() =>
                  onRateResponse(
                    briefingRespId,
                    mission.responseFeedback?.[briefingRespId]?.rating === 'up' ? null : 'up',
                    'Executive Briefing',
                    report.executiveSummary.slice(0, 140)
                  )
                }
                aria-pressed={mission.responseFeedback?.[briefingRespId]?.rating === 'up'}
                title="Helpful briefing"
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${
                  mission.responseFeedback?.[briefingRespId]?.rating === 'up'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-medium'
                    : 'bg-white border-neutral-200 text-neutral-600 hover:text-emerald-700 hover:border-emerald-300'
                }`}
              >
                <ThumbsUp className="w-3.5 h-3.5" />
                {mission.responseFeedback?.[briefingRespId]?.rating === 'up' && <span>Liked</span>}
              </button>
              <button
                type="button"
                onClick={() =>
                  onRateResponse(
                    briefingRespId,
                    mission.responseFeedback?.[briefingRespId]?.rating === 'down' ? null : 'down',
                    'Executive Briefing',
                    report.executiveSummary.slice(0, 140)
                  )
                }
                aria-pressed={mission.responseFeedback?.[briefingRespId]?.rating === 'down'}
                title="Needs improvement"
                className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs flex items-center gap-1 cursor-pointer ${
                  mission.responseFeedback?.[briefingRespId]?.rating === 'down'
                    ? 'bg-rose-50 border-rose-300 text-rose-700 font-medium'
                    : 'bg-white border-neutral-200 text-neutral-600 hover:text-rose-700 hover:border-rose-300'
                }`}
              >
                <ThumbsDown className="w-3.5 h-3.5" />
                {mission.responseFeedback?.[briefingRespId]?.rating === 'down' && <span>Flagged</span>}
              </button>
            </div>
          )}
          {advancedMode && feedbackEntries.length > 0 && (
            <span className="text-[11px] font-mono text-neutral-600 inline-flex items-center gap-2 pl-2 border-l border-neutral-200">
              <span>{likeCount} up</span>
              <span>{dislikeCount} down</span>
            </span>
          )}
        </div>
      </div>

      {/* SMART NEXT-STEP SUGGESTIONS DIRECTLY BELOW THE RESPONSE */}
      {(() => {
        const hasWebsiteArt = Boolean(inlineModel.websiteArtifact);
        const hasBudgetArt =
          inlineModel.costTables.length > 0 ||
          mission.artifacts.some((a) => /cost_estimates|financial_model/i.test(a.name));
        const hasLaunchPlanArt =
          mission.artifacts.some((a) => /business_blueprint|launch_focus_plan/i.test(a.name)) ||
          Boolean(mission.selectedFocuses?.includes('launch_plan'));
        const hasStepGuideArt =
          mission.artifacts.some((a) => /step_by_step_guide/i.test(a.name)) ||
          Boolean(mission.selectedFocuses?.includes('step_guide'));
        const hasBusinessIdeaArt =
          mission.artifacts.some((a) => /business_idea_offer|business_blueprint/i.test(a.name)) ||
          Boolean(mission.selectedFocuses?.includes('business_idea'));

        const nextStepActions: Array<{
          id: string;
          label: string;
          desc: string;
          icon: React.ComponentType<{ className?: string }>;
          instruction: string;
        }> = [];

        if (!hasWebsiteArt) {
          nextStepActions.push({
            id: 'next-build-website',
            label: 'Build a Website for This Idea',
            desc: 'Generate an interactive starter website preview tailored to this offer',
            icon: Globe,
            instruction:
              'Build a clean, responsive starter website prototype for this business using the existing mission context, pricing, and offer details.',
          });
        }
        if (!hasBudgetArt) {
          nextStepActions.push({
            id: 'next-estimate-budget',
            label: 'Estimate Startup Budget',
            desc: 'Calculate startup costs, pricing tiers, and monthly break-even targets',
            icon: Calculator,
            instruction:
              'Estimate startup budget, realistic unit pricing tiers, and monthly break-even targets in local currency (with financial_model.csv) for this business.',
          });
        }
        if (!hasLaunchPlanArt) {
          nextStepActions.push({
            id: 'next-focus-first',
            label: 'Where to Focus First',
            desc: 'Get a prioritized 30-day launch plan & top action focus',
            icon: Compass,
            instruction:
              'Show me where to focus first with a practical, prioritized 30-day launch plan tailored to this project.',
          });
        }
        if (!hasStepGuideArt) {
          nextStepActions.push({
            id: 'next-coach-steps',
            label: 'Coach Me Step-by-Step',
            desc: 'Turn this into an easy week-by-week beginner action checklist',
            icon: ListChecks,
            instruction:
              'Coach me step-by-step with an easy beginner-friendly week-by-week checklist based on what we already built.',
          });
        }
        if (!hasBusinessIdeaArt && hasWebsiteArt) {
          nextStepActions.push({
            id: 'next-develop-idea',
            label: 'Develop Business Idea & Offer',
            desc: 'Sharpen your customer positioning, offer hook, and differentiation',
            icon: Lightbulb,
            instruction:
              'Develop a focused business idea brief, ideal customer profile, and core offer complementing this website.',
          });
        }

        if (nextStepActions.length === 0 && !inlineModel.isBusinessMission && !hasWebsiteArt) {
          return null;
        }

        return (
          <section
            data-testid="smart-next-step-suggestions"
            className="bg-white border border-neutral-200 rounded-2xl p-4 sm:p-5 space-y-3 shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-neutral-950">
                  What would you like to do next?
                </h3>
                <p className="text-xs text-neutral-500">
                  Add any remaining piece using the work already completed above — zero re-typing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsGoogleConnectOpen(true)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 border-b-2 border-b-[#B48418] text-xs font-semibold text-neutral-900 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <MapPin className="w-3.5 h-3.5 text-[#8B6608]" />
                <span>Connect to Google Maps</span>
              </button>
            </div>

            {onContinueMission && nextStepActions.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {nextStepActions.map((act) => {
                  const Icon = act.icon;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      disabled={isContinuing}
                      onClick={() => void onContinueMission(act.instruction, 'add')}
                      className="p-3.5 rounded-xl border border-neutral-200 hover:border-[#C89B2B] bg-neutral-50/70 hover:bg-amber-50/50 text-left transition-all cursor-pointer disabled:opacity-50 flex flex-col justify-between gap-2 group"
                    >
                      <div className="flex items-center gap-2 text-xs font-semibold text-neutral-950 group-hover:text-[#8B6608]">
                        <span className="w-6 h-6 rounded-lg bg-white border border-neutral-200 flex items-center justify-center shrink-0">
                          <Icon className="w-3.5 h-3.5 text-[#B48418]" />
                        </span>
                        <span>{act.label}</span>
                      </div>
                      <p className="text-[11px] text-neutral-600 leading-snug">{act.desc}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        );
      })()}

      {/* Continue Improving This Mission */}
      {onContinueMission && (
        <MissionContinuationPanel
          mission={mission}
          isBusy={isContinuing}
          onContinueMission={onContinueMission}
          onRestoreVersion={onRestoreVersion}
        />
      )}

      <GoogleBusinessConnectCard
        isOpen={isGoogleConnectOpen}
        onClose={() => setIsGoogleConnectOpen(false)}
        idToken={idToken}
        initialValues={{
          businessName: mission.businessProfile?.businessName,
          businessType: mission.businessProfile?.businessType,
          addressOrServiceArea:
            mission.businessProfile?.city && mission.businessProfile?.country
              ? `${mission.businessProfile.city}, ${mission.businessProfile.country}`
              : undefined,
          websiteUrl: effectivePrototypeUrl,
        }}
      />

      {/* Search Query Intensity, Result Volume & Elapsed Time (D3 Visualization) */}
      <SearchPerformanceChart
        currentMission={mission}
        missions={missions}
        idToken={idToken}
        onSelectMission={onSelectMission}
        onForkGoal={onForkGoal}
      />

      {/* Technical Verification Matrix & Telemetry (Advanced Mode Only) */}
      {advancedMode && (
        <div className="space-y-6 pt-2">
          {(report.performanceMetrics || report.deadlineAssessment) && (
            <div className="bg-white border border-neutral-200 p-5 sm:p-6 rounded-2xl space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-sm text-neutral-950 uppercase tracking-wider flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#B48418]" />
                  <span>Speed, Parallelism &amp; Bottleneck Telemetry</span>
                </h3>
                {report.performanceMetrics && (
                  <span className="text-xs font-mono text-neutral-700 tabular-nums flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#B48418]" />
                    Total Time: {(report.performanceMetrics.totalDurationMs / 1000).toFixed(2)}s ·
                    Completion: {report.performanceMetrics.completionRate}%
                  </span>
                )}
              </div>

              {report.performanceMetrics && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs font-mono">
                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <span className="text-[10px] text-neutral-500 uppercase block">Understand</span>
                    <span className="text-neutral-950 font-bold tabular-nums">
                      {report.performanceMetrics.understandMs}ms
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <span className="text-[10px] text-neutral-500 uppercase block">Planning</span>
                    <span className="text-neutral-950 font-bold tabular-nums">
                      {report.performanceMetrics.planMs}ms
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <span className="text-[10px] text-[#8B6608] uppercase block">Execute</span>
                    <span className="text-neutral-950 font-bold tabular-nums">
                      {(report.performanceMetrics.executionMs / 1000).toFixed(2)}s
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <span className="text-[10px] text-neutral-500 uppercase block">Verify</span>
                    <span className="text-neutral-950 font-bold tabular-nums">
                      {report.performanceMetrics.verificationMs}ms
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
                    <span className="text-[10px] text-emerald-800 uppercase block">Parallel Saved</span>
                    <span className="text-emerald-900 font-bold tabular-nums">
                      {(report.performanceMetrics.timeSavedByParallelMs / 1000).toFixed(2)}s
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-50 border border-neutral-200">
                    <span className="text-[10px] text-neutral-500 uppercase block">Concurrency</span>
                    <span className="text-neutral-950 font-bold tabular-nums">
                      {report.performanceMetrics.maxConcurrencyAchieved}x (
                      {report.performanceMetrics.parallelWavesExecuted} wave
                      {report.performanceMetrics.parallelWavesExecuted === 1 ? '' : 's'})
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {report.verificationLayers && (
            <div className="bg-white border border-neutral-200 p-5 sm:p-6 rounded-2xl space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-sm text-neutral-950 uppercase tracking-wider flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#B48418]" />
                  <span>Multi-Layer Verification Matrix</span>
                </h3>
                <span className="text-xs font-mono text-neutral-500">
                  {realToolsExecuted} Real · {llmReasoningSteps} AI · {simulatedToolsRun} Simulated
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
                {(
                  [
                    report.verificationLayers.structuralValidation,
                    report.verificationLayers.securityTesting,
                    report.verificationLayers.functionalTesting,
                    report.verificationLayers.browserTesting,
                    report.verificationLayers.deploymentVerification,
                  ] as VerificationLayerDetail[]
                ).map((layer, idx) => {
                  const badgeCls =
                    layer.status === 'PASSED'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : layer.status === 'FAILED'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-amber-50 text-[#8B6608] border-[#C89B2B]/40';
                  return (
                    <div
                      key={idx}
                      className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-2 flex flex-col justify-between"
                    >
                      <div className="space-y-1.5">
                        <span className="text-[11px] font-mono font-bold text-neutral-900 block">
                          {layer.name}
                        </span>
                        <span
                          className={`inline-block text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${badgeCls}`}
                        >
                          {layer.status.replace(/_/g, ' ')}
                        </span>
                        <p className="text-[11px] text-neutral-600 font-sans leading-snug">
                          {layer.summary}
                        </p>
                      </div>
                      {layer.issues.length > 0 && (
                        <div className="text-[10px] font-mono text-amber-800 border-t border-neutral-200 pt-1.5">
                          {layer.issues[0]}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {failuresOrLimitations.length > 0 && (
                <div className="p-3.5 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
                  <div className="text-xs font-mono font-semibold text-neutral-800 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[#B48418]" />
                    <span>Limitations &amp; Boundary Notes</span>
                  </div>
                  <ul className="space-y-1 text-xs text-neutral-700">
                    {failuresOrLimitations.map((issue, i) => (
                      <li key={i}>
                        •{' '}
                        {/calculator\s*(?:syntax\s*)?error|could not extract valid arithmetic|unexpected token/i.test(
                          issue
                        )
                          ? toFriendlyCustomerError(issue)
                          : issue}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 6. COLLAPSED "ALL FILES" SECTION AT THE BOTTOM */}
      {mission.artifacts.length > 0 && (
        <section className="bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-xs">
          <button
            type="button"
            onClick={() => setIsAllFilesOpen((prev) => !prev)}
            aria-expanded={isAllFilesOpen}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-neutral-50 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5">
              <FolderOpen className="w-4 h-4 text-[#B48418] shrink-0" />
              <span className="font-semibold text-sm sm:text-base text-neutral-950">
                All files ({mission.artifacts.length})
              </span>
            </div>
            <div className="flex items-center gap-2 text-xs text-neutral-600">
              <span>{isAllFilesOpen ? 'Hide files' : 'Show all generated files'}</span>
              {isAllFilesOpen ? (
                <ChevronUp className="w-4 h-4 text-neutral-500" />
              ) : (
                <ChevronDown className="w-4 h-4 text-neutral-500" />
              )}
            </div>
          </button>

          {isAllFilesOpen && (
            <div className="p-4 sm:p-5 border-t border-neutral-200 bg-neutral-50/60 space-y-2.5">
              {mission.artifacts.map((art) => {
                const linkedTask = mission.tasks.find((t) => t.id === art.stepId);
                return (
                  <div
                    key={art.id}
                    className="p-3.5 rounded-xl bg-white border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <FileCode className="w-4 h-4 text-[#B48418] shrink-0" />
                        <span className="font-mono text-xs sm:text-sm font-semibold text-neutral-950 truncate">
                          {art.name}
                        </span>
                        <SourceLabel
                          kind={inferArtifactSourceLabel(art, linkedTask, isDemoExample)}
                          surface="light"
                          compact
                        />
                      </div>
                      <div className="text-xs text-neutral-500">
                        {art.format.toUpperCase()} · {art.content.length} chars
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {onSelectArtifact && (
                        <button
                          type="button"
                          onClick={() => onSelectArtifact(art)}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-300 text-xs font-medium text-neutral-900 cursor-pointer"
                        >
                          Inspect
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDownloadArtifact(art)}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Download</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-white border border-neutral-200 rounded-2xl shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5">
          {mission.artifacts.length > 0 && (
            <button
              type="button"
              data-testid="download-launch-bundle-report-footer"
              onClick={() => downloadFullLaunchBundle(mission)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Package className="w-4 h-4 text-[#D4AF37]" />
              <span>Download Full Launch Bundle (.zip)</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadReport}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-900 text-xs font-medium flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4 text-[#B48418]" />
            <span>Save Summary (.md)</span>
          </button>
          {onToggleAdvancedMode && (
            <button
              type="button"
              onClick={onToggleAdvancedMode}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-200 text-neutral-700 text-xs font-medium cursor-pointer"
            >
              {advancedMode ? 'Hide Technical Details' : 'Inspect Technical Details'}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onForkGoal}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-800 text-xs font-medium cursor-pointer"
          >
            Start Something New
          </button>
          <button
            type="button"
            onClick={onRerun}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Run Again</span>
          </button>
        </div>
      </div>

      <AiDisclaimerFooter className="pt-2 px-2" />

      {/* Full Screen Website Prototype Overlay */}
      {isFullscreenPreview && inlineModel.websiteArtifact && (
        <div
          className="fixed inset-0 z-50 bg-neutral-950/60 backdrop-blur-xs flex flex-col"
          onClick={() => setIsFullscreenPreview(false)}
        >
          <div
            className="bg-white flex-1 flex flex-col m-0 sm:m-4 sm:rounded-2xl overflow-hidden border border-neutral-200 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 bg-white border-b border-neutral-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs sm:text-sm font-bold text-neutral-950">
                  {inlineModel.websiteArtifact.name}
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-[#C89B2B]/45 text-[#8B6608] text-xs font-semibold">
                  Prototype preview, not published
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadArtifact(inlineModel.websiteArtifact!)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsFullscreenPreview(false)}
                  className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-800 text-xs font-medium flex items-center gap-1 cursor-pointer"
                  aria-label="Close full screen preview"
                >
                  <X className="w-4 h-4" />
                  <span>Close</span>
                </button>
              </div>
            </div>
            <iframe
              title={`Full screen prototype preview — ${inlineModel.websiteArtifact.name}`}
              srcDoc={normalizePrototypeAssetsForOrigin(
                inlineModel.websiteArtifact.content,
                typeof window !== 'undefined' ? window.location.origin : ''
              )}
              sandbox="allow-scripts"
              className="w-full flex-1 border-0 bg-white"
            />
          </div>
        </div>
      )}
    </div>
  );
};
