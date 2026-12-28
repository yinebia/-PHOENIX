import React, { useState } from 'react';
import {
  Sparkles,
  ArrowRight,
  Wrench,
  PlusCircle,
  Play,
  Layout,
  History,
  RotateCcw,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Loader2,
  Palette,
  BadgeDollarSign,
  HelpCircle,
} from 'lucide-react';
import type { Mission } from '../types/agent';

export const ONE_CLICK_REFINEMENT_CHIPS: Array<{
  id: string;
  label: string;
  mode: 'improve' | 'add';
  prompt: string;
}> = [
  {
    id: 'chip-add-faq',
    label: 'Add FAQ Section',
    mode: 'add',
    prompt:
      'Add a clear, responsive FAQ section covering turnaround time, pricing transparency, and booking steps to the starter website.',
  },
  {
    id: 'chip-refine-pricing',
    label: 'Refine Pricing Tiers',
    mode: 'improve',
    prompt:
      'Refine the 3 service pricing tiers with clearer deliverables, target customer fit, and transparent currency alignment on the website.',
  },
  {
    id: 'chip-switch-palette',
    label: 'Switch Color Palette',
    mode: 'improve',
    prompt:
      'Switch the website color palette to an elevated fresh theme with crisp contrast across the header, hero banner, cards, and primary buttons.',
  },
];

interface MissionContinuationPanelProps {
  mission: Mission;
  isBusy?: boolean;
  onContinueMission: (
    instruction: string,
    actionMode?: 'continue' | 'improve' | 'add' | 'fix'
  ) => Promise<void> | void;
  onRestoreVersion?: (versionNumber: number) => Promise<void> | void;
}

export const MissionContinuationPanel: React.FC<MissionContinuationPanelProps> = ({
  mission,
  isBusy = false,
  onContinueMission,
  onRestoreVersion,
}) => {
  const [instruction, setInstruction] = useState('');
  const [selectedMode, setSelectedMode] = useState<
    'improve' | 'add' | 'fix' | 'continue' | undefined
  >(undefined);
  const [showVersions, setShowVersions] = useState(false);

  const hasFailedSteps = mission.tasks.some((t) => t.status === 'failed');
  const hasIncompleteSteps = mission.tasks.some((t) =>
    ['pending', 'paused', 'awaiting_approval', 'skipped'].includes(t.status)
  );
  const hasHtmlArtifact = mission.artifacts.some(
    (a) =>
      a.format?.toLowerCase() === 'html' ||
      a.name?.toLowerCase().endsWith('.html')
  );
  const completedCount = mission.tasks.filter((t) => t.status === 'completed').length;
  const currentVer = mission.currentVersion || 1;
  const versions = mission.versions || [];

  const quickActions: Array<{
    id: string;
    label: string;
    mode: 'continue' | 'improve' | 'add' | 'fix';
    prompt: string;
    icon: React.ReactNode;
  }> = [];

  if (hasFailedSteps) {
    quickActions.push({
      id: 'fix-failed',
      label: 'Fix unfinished step',
      mode: 'fix',
      prompt: 'Fix the unfinished or failed step cleanly and re-verify all deliverables.',
      icon: <Wrench className="w-3.5 h-3.5 text-[#B48418]" />,
    });
  } else if (hasIncompleteSteps) {
    quickActions.push({
      id: 'continue-steps',
      label: 'Continue remaining steps',
      mode: 'continue',
      prompt: 'Continue executing all remaining steps and finalize verification.',
      icon: <Play className="w-3.5 h-3.5 text-[#B48418]" />,
    });
  }

  if (hasHtmlArtifact) {
    quickActions.push({
      id: 'improve-web',
      label: 'Improve generated website',
      mode: 'improve',
      prompt: 'Improve the website layout with a crisp FAQ section, social proof placeholders, and cleaner mobile spacing.',
      icon: <Layout className="w-3.5 h-3.5 text-[#B48418]" />,
    });
  }

  quickActions.push({
    id: 'add-req',
    label: 'Add new requirement',
    mode: 'add',
    prompt: hasHtmlArtifact
      ? 'Add a clear FAQ section and transparent USD starter tiers to the deliverables.'
      : 'Add an actionable 30-day launch checklist and FAQ answers to the deliverables.',
    icon: <PlusCircle className="w-3.5 h-3.5 text-[#B48418]" />,
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = instruction.trim();
    if (!clean || isBusy) return;
    await onContinueMission(clean, selectedMode);
    setInstruction('');
    setSelectedMode(undefined);
  };

  return (
    <section
      aria-label="Continue Improving This Mission"
      className="bg-white border border-neutral-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-4"
    >
      {/* Header & Version Pill */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <Sparkles className="w-4 h-4" />
            </span>
            <h3 className="font-editorial font-bold text-lg text-neutral-950 tracking-tight">
              Continue Improving This Mission
            </h3>
          </div>
          <p className="text-sm text-neutral-600 leading-relaxed max-w-2xl">
            Your mission doesn&apos;t have to end here. Tell PHOENIX what you want to change, add, fix or improve.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="px-2.5 py-1 rounded-lg bg-neutral-100 border border-neutral-200 text-xs font-medium text-neutral-700 tabular-nums">
            Version v{currentVer}
          </span>
          {versions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowVersions((v) => !v)}
              className="px-2.5 py-1 rounded-lg bg-white hover:bg-neutral-50 border border-neutral-200 text-xs font-medium text-neutral-700 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-[#B48418]" />
              <span>History ({versions.length})</span>
              {showVersions ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Latest What Changed Banner */}
      {mission.lastChangeSummary && (
        <div className="p-3.5 rounded-xl bg-neutral-50 border border-[#C89B2B]/35 flex items-start gap-2.5 text-xs text-neutral-700">
          <CheckCircle2 className="w-4 h-4 text-[#B48418] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-semibold text-neutral-950">
              What changed in Version {currentVer}
            </div>
            <p className="leading-relaxed text-neutral-600">{mission.lastChangeSummary}</p>
          </div>
        </div>
      )}

      {/* 1-Click Instant Refinement Chips */}
      <div className="space-y-1.5">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
          1-Click Instant Refinements
        </div>
        <div className="flex flex-wrap gap-2">
          {ONE_CLICK_REFINEMENT_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              disabled={isBusy}
              onClick={() => void onContinueMission(chip.prompt, chip.mode)}
              className="px-3.5 py-2 rounded-xl bg-amber-50/75 hover:bg-amber-100/80 border border-[#C89B2B]/45 text-xs font-semibold text-[#7A5806] flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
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

      {/* Quick Contextual Actions */}
      <div className="flex flex-wrap gap-2">
        {quickActions.map((qa) => (
          <button
            key={qa.id}
            type="button"
            disabled={isBusy}
            onClick={() => {
              setSelectedMode(qa.mode);
              setInstruction(qa.prompt);
            }}
            className="px-3 py-1.5 rounded-xl bg-neutral-50 hover:bg-white border border-neutral-200 hover:border-[#C89B2B]/60 text-xs font-medium text-neutral-800 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
          >
            {qa.icon}
            <span>{qa.label}</span>
          </button>
        ))}
      </div>

      {/* Main Continuation Form */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            disabled={isBusy}
            placeholder={
              hasFailedSteps
                ? 'Describe how to fix the unfinished step or adjust the plan...'
                : hasHtmlArtifact
                ? 'e.g., Improve the website hero, add an FAQ section, or refine USD pricing...'
                : 'Tell PHOENIX what to change, add, fix, or improve next...'
            }
            className="flex-1 min-w-0 bg-white border border-neutral-300 focus:border-[#C89B2B] rounded-xl px-4 py-2.5 text-sm text-neutral-950 placeholder:text-neutral-400 focus:outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={isBusy || !instruction.trim()}
            className="px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 disabled:bg-neutral-300 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            {isBusy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin text-[#D4AF37]" />
                <span>Updating Mission...</span>
              </>
            ) : (
              <>
                <span>Continue &amp; Apply</span>
                <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
              </>
            )}
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
          <span>
            Preserves {completedCount} completed step{completedCount === 1 ? '' : 's'} &amp; updates only targeted deliverables.
          </span>
          {selectedMode && (
            <button
              type="button"
              onClick={() => setSelectedMode(undefined)}
              className="text-neutral-600 hover:text-neutral-950 underline cursor-pointer"
            >
              Mode: {selectedMode} (clear)
            </button>
          )}
        </div>
      </form>

      {/* Saved Version History & Restore */}
      {showVersions && versions.length > 0 && (
        <div className="pt-3 border-t border-neutral-200 space-y-2.5">
          <div className="text-xs font-semibold text-neutral-900">
            Saved Version Checkpoints
          </div>
          <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
            {[...versions]
              .sort((a, b) => b.versionNumber - a.versionNumber)
              .map((ver) => (
                <div
                  key={`ver-${ver.versionNumber}`}
                  className="p-3 rounded-xl bg-neutral-50 border border-neutral-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="px-2 py-0.5 rounded bg-white border border-neutral-200 font-semibold text-neutral-900 tabular-nums">
                        v{ver.versionNumber}
                      </span>
                      <span className="text-neutral-500 tabular-nums">
                        {new Date(ver.createdAt).toLocaleString()}
                      </span>
                      <span className="text-neutral-600">
                        · {ver.snapshot?.artifacts?.length || 0} deliverable(s)
                      </span>
                    </div>
                    <div className="text-xs font-medium text-neutral-900 truncate">
                      Request: {ver.changeRequest}
                    </div>
                    <div className="text-[11px] text-neutral-600 line-clamp-2">
                      {ver.changeSummary}
                    </div>
                  </div>
                  {onRestoreVersion && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onRestoreVersion(ver.versionNumber)}
                      className="px-3 py-1.5 rounded-lg bg-white hover:bg-neutral-100 border border-neutral-300 text-xs font-medium text-neutral-800 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-center disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-[#B48418]" />
                      <span>Restore v{ver.versionNumber}</span>
                    </button>
                  )}
                </div>
              ))}
          </div>
        </div>
      )}
    </section>
  );
};
