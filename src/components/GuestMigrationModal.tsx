import React, { useState } from 'react';
import {
  ArrowRight,
  CheckSquare,
  Square,
  FileCode,
  AlertTriangle,
  Sparkles,
  X,
  MessageSquare,
} from 'lucide-react';
import type { PendingGuestMissionSummary } from '../types/agent';

interface GuestMigrationModalProps {
  pendingMissions: PendingGuestMissionSummary[];
  pendingChatCount?: number;
  onConfirm: (selectedIds: string[], includeChat: boolean) => Promise<void>;
  onDecline: () => Promise<void>;
  onKeepLater: () => void;
}

export const GuestMigrationModal: React.FC<GuestMigrationModalProps> = ({
  pendingMissions,
  pendingChatCount = 0,
  onConfirm,
  onDecline,
  onKeepLater,
}) => {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    pendingMissions.map((m) => m.id)
  );
  const [includeChat, setIncludeChat] = useState<boolean>(pendingChatCount > 0);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (pendingMissions.length === 0 && pendingChatCount === 0) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleConfirm = async () => {
    if (selectedIds.length === 0 && !(pendingChatCount > 0 && includeChat)) {
      setErrorMsg(
        'Select at least one mission or chat thread to transfer, or choose "Discard Guest Drafts".'
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await onConfirm(selectedIds, includeChat);
    } catch (err: any) {
      setErrorMsg(
        err?.message ||
          'Migration could not be completed. Your guest session work was preserved safely.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDecline = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await onDecline();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to clear guest queue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-neutral-950/45 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg bg-white border border-neutral-200 rounded-2xl shadow-2xl overflow-hidden">
        <div className="p-5 border-b border-neutral-200 flex items-center justify-between bg-white">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-editorial font-bold text-base text-neutral-950">
                Transfer Guest Work Into Your Account?
              </h2>
              <p className="text-xs text-neutral-500">
                Explicit confirmation required · Zero duplication guarantee
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onKeepLater}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 cursor-pointer"
            title="Decide later (keep guest session untouched)"
            aria-label="Decide later"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 bg-white">
          <p className="text-xs sm:text-sm text-neutral-700 leading-relaxed">
            You created{' '}
            {pendingMissions.length > 0 && (
              <>
                <strong className="text-neutral-950">{pendingMissions.length}</strong> mission(s)
              </>
            )}
            {pendingMissions.length > 0 && pendingChatCount > 0 && ' and '}
            {pendingChatCount > 0 && (
              <>
                <strong className="text-neutral-950">{pendingChatCount}</strong> AI chat message(s)
              </>
            )}{' '}
            as a guest in this browser session. Would you like to import them into your private account workspace?
          </p>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {pendingMissions.length > 0 && (
            <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
              {pendingMissions.map((m) => {
                const checked = selectedIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleId(m.id)}
                    className={`w-full text-left p-3 rounded-xl border transition-all flex items-start gap-3 cursor-pointer ${
                      checked
                        ? 'bg-amber-50/40 border-[#C89B2B]/60'
                        : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300'
                    }`}
                  >
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-[#B48418] shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-neutral-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-neutral-950 truncate">
                          {m.title}
                        </span>
                        <span className="text-[11px] text-neutral-600 shrink-0 flex items-center gap-1">
                          <FileCode className="w-3 h-3 text-[#B48418]" />
                          {m.artifactsCount} file(s)
                        </span>
                      </div>
                      <p className="text-[11px] text-neutral-500 line-clamp-1 mt-0.5">{m.goal}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {pendingChatCount > 0 && (
            <button
              type="button"
              onClick={() => setIncludeChat((prev) => !prev)}
              className={`w-full text-left p-3 rounded-xl border transition-all flex items-center gap-3 cursor-pointer ${
                includeChat
                  ? 'bg-amber-50/40 border-[#C89B2B]/60'
                  : 'bg-neutral-50 border-neutral-200 hover:border-neutral-300'
              }`}
            >
              {includeChat ? (
                <CheckSquare className="w-4 h-4 text-[#B48418] shrink-0" />
              ) : (
                <Square className="w-4 h-4 text-neutral-400 shrink-0" />
              )}
              <MessageSquare className="w-4 h-4 text-[#B48418] shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-xs text-neutral-950">
                  Include Guest AI Chat Conversation ({pendingChatCount} messages)
                </div>
                <div className="text-[11px] text-neutral-600">
                  Preserves full multi-turn chat history without duplicating messages.
                </div>
              </div>
            </button>
          )}

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-3 border-t border-neutral-200">
            <button
              type="button"
              disabled={busy}
              onClick={handleDecline}
              className="px-4 py-2.5 rounded-xl bg-white hover:bg-neutral-50 border border-neutral-300 text-neutral-700 text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              Discard Guest Drafts
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirm}
              className="px-5 py-2.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span>
                {busy
                  ? 'Transferring Safely...'
                  : selectedIds.length > 0
                  ? `Transfer ${selectedIds.length} Mission(s) to My Account`
                  : 'Transfer Chat to My Account'}
              </span>
              <ArrowRight className="w-4 h-4 text-[#D4AF37]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
