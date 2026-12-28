import React from 'react';
import { X, ShieldCheck, Lock, Clock, Trash2, Server } from 'lucide-react';

interface PrivacyPolicyModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-5 border-b border-neutral-200 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial font-bold text-base text-neutral-950">
                PHOENIX Privacy, Workspace Isolation &amp; Data Retention Policy
              </h2>
              <p className="text-xs text-neutral-500">
                Customer goals, generated deliverables, and execution logs remain strictly private
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 cursor-pointer"
            aria-label="Close privacy policy"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-xs sm:text-sm text-neutral-700 leading-relaxed max-h-[75vh] overflow-y-auto bg-white">
          <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-neutral-950">
              <Clock className="w-4 h-4 text-[#B48418]" />
              <span>1. Guest Access &amp; 24-Hour Temporary Isolation</span>
            </div>
            <p className="text-neutral-600 text-xs leading-relaxed">
              Guests are assigned a cryptographically signed, HTTP-only session identifier so their missions, deliverables, and feedback are isolated from all other visitors. Guest trials include up to{' '}
              <strong className="text-neutral-950">5 missions / 40 execution steps</strong> and automatically expire after{' '}
              <strong className="text-neutral-950">24 hours</strong> or if you clear browser data/switch devices.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-neutral-950">
              <Lock className="w-4 h-4 text-[#B48418]" />
              <span>2. Registered Account Private Workspaces</span>
            </div>
            <p className="text-neutral-600 text-xs leading-relaxed">
              When you sign in with Google or a verified email account, your missions and deliverables are scoped strictly to your authenticated user ID (<code>/users/&#123;uid&#125;/missions</code> and isolated server workspace). Backend ownership verification and deployed Firestore security rules reject cross-user reads, writes, or ID tampering.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-neutral-950">
              <Server className="w-4 h-4 text-[#B48418]" />
              <span>3. Separation of Administrative Diagnostics</span>
            </div>
            <p className="text-neutral-600 text-xs leading-relaxed">
              Customer conversations, prompts, and generated business prototypes are{' '}
              <strong className="text-neutral-950">never public</strong> and are never exposed inside operator or admin views. Admin endpoints return aggregate counts and diagnostic health logs behind verified administrator authentication.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-neutral-50 border border-neutral-200 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-neutral-950">
              <Trash2 className="w-4 h-4 text-[#B48418]" />
              <span>4. Control &amp; Deletion</span>
            </div>
            <p className="text-neutral-600 text-xs leading-relaxed">
              You may transfer eligible guest missions into your new account with explicit confirmation, keep them separate, or delete any individual mission or your archive at any time from your Projects drawer.
            </p>
          </div>
        </div>

        <div className="p-4 border-t border-neutral-200 bg-neutral-50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
