import React from 'react';
import {
  CheckCircle2,
  Sparkles,
  BookOpen,
  TrendingUp,
  Paperclip,
  Clock,
  Calculator,
  ShieldCheck,
} from 'lucide-react';
import { Artifact, SourceLabelKind, Task } from '../types/agent';

interface SourceLabelProps {
  kind: SourceLabelKind;
  surface?: 'light' | 'dark';
  compact?: boolean;
  className?: string;
}

const LIGHT_STYLES: Record<SourceLabelKind, string> = {
  'Verified information': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'System check': 'bg-emerald-50 text-emerald-800 border-emerald-200',
  'Calculated result': 'bg-sky-50 text-sky-800 border-sky-200',
  'AI-generated draft': 'bg-amber-50 text-amber-800 border-amber-200',
  'Illustrative example': 'bg-neutral-100 text-neutral-700 border-neutral-200',
  'Estimated projection': 'bg-sky-50 text-sky-800 border-sky-200',
  'User-provided information': 'bg-neutral-100 text-neutral-800 border-neutral-300',
  'Awaiting external confirmation': 'bg-amber-50 text-amber-900 border-amber-300',
};

const DARK_STYLES: Record<SourceLabelKind, string> = {
  'Verified information': 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  'System check': 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  'Calculated result': 'bg-cyan-500/10 text-cyan-200 border-cyan-500/30',
  'AI-generated draft': 'bg-amber-500/10 text-amber-200 border-amber-400/30',
  'Illustrative example': 'bg-slate-800/80 text-slate-300 border-slate-700',
  'Estimated projection': 'bg-cyan-500/10 text-cyan-200 border-cyan-500/30',
  'User-provided information': 'bg-slate-800/90 text-slate-200 border-slate-600/80',
  'Awaiting external confirmation': 'bg-amber-500/15 text-amber-200 border-amber-400/40',
};

function getLabelIcon(kind: SourceLabelKind) {
  switch (kind) {
    case 'Verified information':
      return <CheckCircle2 className="w-3 h-3 shrink-0" />;
    case 'System check':
      return <ShieldCheck className="w-3 h-3 shrink-0" />;
    case 'Calculated result':
      return <Calculator className="w-3 h-3 shrink-0" />;
    case 'AI-generated draft':
      return <Sparkles className="w-3 h-3 shrink-0" />;
    case 'Illustrative example':
      return <BookOpen className="w-3 h-3 shrink-0" />;
    case 'Estimated projection':
      return <TrendingUp className="w-3 h-3 shrink-0" />;
    case 'User-provided information':
      return <Paperclip className="w-3 h-3 shrink-0" />;
    case 'Awaiting external confirmation':
      return <Clock className="w-3 h-3 shrink-0" />;
  }
}

export const SourceLabel: React.FC<SourceLabelProps> = ({
  kind,
  surface = 'dark',
  compact = false,
  className = '',
}) => {
  const palette = surface === 'light' ? LIGHT_STYLES[kind] : DARK_STYLES[kind];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border font-medium whitespace-nowrap ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${palette} ${className}`}
    >
      {getLabelIcon(kind)}
      <span>{kind}</span>
    </span>
  );
};

export function inferTaskSourceLabel(task: Task, isDemoExample?: boolean): SourceLabelKind {
  if (task.sourceLabel) return task.sourceLabel;
  if (isDemoExample) {
    if (task.tool === 'calculator') return 'Calculated result';
    if (task.tool === 'artifact_validator' || task.tool === 'verification_harness') {
      return 'System check';
    }
    return 'Illustrative example';
  }
  if (task.tool === 'web_search') {
    if (task.toolOutput?.illustrativeExample) return 'Illustrative example';
    if (!task.toolOutput?.isFallback && (task.groundingSources?.length || 0) > 0) {
      return 'Verified information';
    }
    return 'Awaiting external confirmation';
  }
  if (task.tool === 'calculator') {
    const labelStr = String(task.toolOutput?.label || '').toLowerCase();
    if (labelStr.includes('estimated')) return 'Estimated projection';
    return 'Calculated result';
  }
  if (task.tool === 'exchange_rates' || task.tool === 'country_data') {
    const outLabel = String(task.toolOutput?.sourceLabel || '');
    if (outLabel === 'Estimated projection' || task.toolOutput?.isFallback) {
      return 'Estimated projection';
    }
    return 'Verified information';
  }
  if (task.tool === 'artifact_validator' || task.tool === 'verification_harness') {
    return 'System check';
  }
  if (task.toolType === 'SIMULATED' || task.simulated) {
    return 'Awaiting external confirmation';
  }
  return 'AI-generated draft';
}

export function inferArtifactSourceLabel(
  artifact: Artifact,
  linkedTask?: Task,
  isDemoExample?: boolean
): SourceLabelKind {
  if (artifact.sourceLabel) return artifact.sourceLabel;
  if (linkedTask) return inferTaskSourceLabel(linkedTask, isDemoExample);
  if (isDemoExample) return 'Illustrative example';
  if (artifact.isRealExecution || artifact.validated) return 'System check';
  return 'AI-generated draft';
}
