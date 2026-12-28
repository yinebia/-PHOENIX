import React from 'react';
import {
  ArrowRight,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  FileText,
} from 'lucide-react';
import { PhoenixEmblem } from './PhoenixEmblem';
import { CelebrationDecision } from '../utils/celebration';

interface SuccessCelebrationBannerProps {
  decision: CelebrationDecision;
  animationsEnabled?: boolean;
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
  artifactCount?: number;
}

export const SuccessCelebrationBanner: React.FC<SuccessCelebrationBannerProps> = ({
  decision,
  animationsEnabled = true,
  primaryActionLabel,
  onPrimaryAction,
  artifactCount = 0,
}) => {
  if (decision.kind === 'none') return null;

  if (decision.kind === 'failed') {
    return (
      <div className="bg-rose-50 border border-rose-200 p-5 sm:p-6 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-xl bg-white text-rose-600 border border-rose-200 shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-editorial font-bold text-base text-neutral-950">
              {decision.headline}
            </h3>
            <p className="text-xs sm:text-sm text-rose-900 leading-relaxed">
              {decision.message}
            </p>
          </div>
        </div>
        {onPrimaryAction && primaryActionLabel && (
          <button
            type="button"
            onClick={onPrimaryAction}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer"
          >
            <span>{primaryActionLabel}</span>
            <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
          </button>
        )}
      </div>
    );
  }

  if (decision.kind === 'partial' || decision.kind === 'simulated_only') {
    return (
      <div className="bg-amber-50/70 border border-amber-200 p-5 sm:p-6 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 rounded-xl bg-white text-amber-700 border border-amber-200 shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h3 className="font-editorial font-bold text-base text-neutral-950">
              {decision.headline}
            </h3>
            <p className="text-xs sm:text-sm text-neutral-700 leading-relaxed">
              {decision.message}
            </p>
          </div>
        </div>
        {onPrimaryAction && primaryActionLabel && (
          <button
            type="button"
            onClick={onPrimaryAction}
            className="min-h-[42px] px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#D4AF37]" />
            <span>{primaryActionLabel}</span>
            <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
          </button>
        )}
      </div>
    );
  }

  const isLevel3 = decision.level === 3;

  return (
    <div
      className={`relative overflow-hidden bg-white p-5 sm:p-6 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 transition-all shadow-sm ${
        isLevel3 ? 'border-[#C89B2B]/60' : 'border-neutral-200'
      }`}
    >
      <div className="relative flex items-center gap-4">
        {isLevel3 ? (
          <PhoenixEmblem
            size="lg"
            surface="light"
            mood="celebrating"
            animationsEnabled={animationsEnabled}
          />
        ) : (
          <div className="w-12 h-12 rounded-xl bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608] flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        )}

        <div className="space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8B6608]">
            <Sparkles className="w-3.5 h-3.5 text-[#C89B2B] shrink-0" />
            <span>{isLevel3 ? 'Verified & Ready' : 'Completed'}</span>
          </div>
          <h3 className="font-editorial font-bold text-lg sm:text-xl text-neutral-950">
            {decision.headline}
          </h3>
          <p className="text-xs sm:text-sm text-neutral-600 leading-relaxed">
            {decision.message}
          </p>
        </div>
      </div>

      {onPrimaryAction && (
        <button
          type="button"
          onClick={onPrimaryAction}
          className="relative min-h-[42px] px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-semibold text-xs flex items-center justify-center gap-2 transition-colors shrink-0 cursor-pointer"
        >
          <span>
            {primaryActionLabel ||
              (artifactCount > 0 ? 'View Your Completed Work' : 'View Results')}
          </span>
          <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
        </button>
      )}
    </div>
  );
};
