import React from 'react';
import { X, HelpCircle, Target, GitBranch, ShieldCheck, Award, RefreshCw } from 'lucide-react';

interface HelpModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenShortcuts?: () => void;
}

export const HelpModal: React.FC<HelpModalProps> = ({ isOpen, onClose, onOpenShortcuts }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-neutral-950/45 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 bg-white border-b border-neutral-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <HelpCircle className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-editorial font-bold text-base text-neutral-950">
                How PHOENIX Works
              </h3>
              <p className="text-xs text-neutral-500">
                Simple on the surface, six-stage verification underneath
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer"
            aria-label="Close help"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-6 font-sans text-xs sm:text-sm text-neutral-700 bg-white">
          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-neutral-950 flex items-center gap-2">
              <Target className="w-4 h-4 text-[#B48418]" />
              1. Six-Stage Execution Intelligence
            </h4>
            <p className="leading-relaxed text-neutral-600">
              PHOENIX turns human intentions into digital outcomes across six structured stages:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-600 text-xs">
              <li>
                <strong className="text-neutral-950">UNDERSTAND:</strong> Interprets your goal, resource constraints, and missing inputs.
              </li>
              <li>
                <strong className="text-neutral-950">STRATEGISE:</strong> Identifies opportunities/risks and builds a dependency-aware DAG.
              </li>
              <li>
                <strong className="text-neutral-950">EXECUTE:</strong> Runs real backend tools, AI deliverable synthesis, or labeled demo routines.
              </li>
              <li>
                <strong className="text-neutral-950">COORDINATE:</strong> Passes upstream outputs between dependent tasks and maintains checkpoints.
              </li>
              <li>
                <strong className="text-neutral-950">VERIFY &amp; RECOVER:</strong> Checks outputs deterministically, handles errors, and retries safely.
              </li>
              <li>
                <strong className="text-neutral-950">DELIVER:</strong> Issues an honest report with completed assets and unresolved issues.
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-neutral-950 flex items-center gap-2">
              <GitBranch className="w-4 h-4 text-[#B48418]" />
              2. Clear Source Labels on Every Output
            </h4>
            <p className="leading-relaxed text-neutral-600">
              PHOENIX labels every piece of information clearly so illustrative examples or estimates are never confused with verified facts:
            </p>
            <ul className="list-disc pl-5 space-y-1.5 text-neutral-600 text-xs">
              <li>
                <strong className="text-emerald-800">Verified information:</strong> Live external sources with real links and retrieval dates.
              </li>
              <li>
                <strong className="text-sky-800">Calculated result:</strong> Deterministic arithmetic computed by the backend math engine.
              </li>
              <li>
                <strong className="text-emerald-800">System check:</strong> Structural and security validation checks run over your generated files.
              </li>
              <li>
                <strong className="text-[#8B6608]">AI-generated draft:</strong> Structured plans, writing, or starter website code created for you to review.
              </li>
              <li>
                <strong className="text-sky-800">Estimated projection:</strong> Sensible starter assumptions used when exact numbers were not supplied.
              </li>
              <li>
                <strong className="text-neutral-900">Illustrative example:</strong> Sample figures or scenarios shown purely as guidance.
              </li>
              <li>
                <strong className="text-neutral-900">User-provided information:</strong> Details, photos, or documents you shared directly.
              </li>
              <li>
                <strong className="text-amber-800">Awaiting external confirmation:</strong> Preview drafts that have not been sent, paid, or published live.
              </li>
            </ul>
          </div>

          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-neutral-950 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#B48418]" />
              3. Autonomy with Human Control (Approval Gates)
            </h4>
            <p className="leading-relaxed text-neutral-600">
              PHOENIX pauses automatically before steps involving spending money, sending emails, contacting prospective customers, or publishing websites. You decide whether to{' '}
              <strong className="text-neutral-950">Approve &amp; Execute</strong> or{' '}
              <strong className="text-neutral-950">Skip This Step</strong>.
            </p>
          </div>

          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-neutral-950 flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#B48418]" />
              4. Continuous Improvement &amp; Version History
            </h4>
            <p className="leading-relaxed text-neutral-600">
              After any mission finishes or pauses, you can keep improving it directly without starting over. PHOENIX preserves unaffected steps, modifies existing deliverables in place, and lets you restore earlier saved versions anytime.
            </p>
          </div>

          <div className="space-y-2">
            <h4 className="font-semibold text-sm text-neutral-950 flex items-center gap-2">
              <Award className="w-4 h-4 text-[#B48418]" />
              5. Controls &amp; Deliverable Vault
            </h4>
            <p className="leading-relaxed text-neutral-600">
              Use <span className="font-mono font-semibold text-neutral-900">PAUSE</span>,{' '}
              <span className="font-mono font-semibold text-neutral-900">RESUME</span>,{' '}
              <span className="font-mono font-semibold text-neutral-900">STEP NEXT</span>, and{' '}
              <span className="font-mono font-semibold text-neutral-900">CANCEL</span> anytime. Inspect or download any generated HTML website, strategy document, or verification report directly from the workspace.
            </p>
          </div>
        </div>

        <div className="p-4 bg-neutral-50 border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2">
          {onOpenShortcuts ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenShortcuts();
              }}
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-neutral-100 border border-neutral-300 text-neutral-700 text-xs font-medium transition-colors cursor-pointer"
            >
              Keyboard Shortcuts (?)
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
