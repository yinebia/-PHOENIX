import React from 'react';
import { ShieldCheck, Lock } from 'lucide-react';

export const SystemNoticeBanner: React.FC = () => {
  return (
    <div className="bg-neutral-50 border-b border-neutral-200 px-4 py-2">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-neutral-700">
          <span className="flex h-2 w-2 relative">
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#C89B2B]" />
          </span>
          <span className="font-mono text-neutral-950 font-semibold uppercase tracking-wider">
            PHOENIX Hybrid Execution Core
          </span>
          <span className="hidden sm:inline text-neutral-300">|</span>
          <span className="text-neutral-600">
            Real backend tools &amp; Gemini reasoning active. External publishing and outreach actions require explicit approval.
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Honest Verification</span>
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[#C89B2B]/10 border border-[#C89B2B]/35 text-[#7A5907] text-[11px] font-medium">
            <Lock className="w-3.5 h-3.5 text-[#B48418]" />
            <span>Human Approval Gates</span>
          </div>
        </div>
      </div>
    </div>
  );
};
