import React from 'react';
import { X, Keyboard, Compass, PlayCircle, MessageSquare } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
  hasActiveMission?: boolean;
  hasReport?: boolean;
}

interface ShortcutItem {
  keys: string[];
  description: string;
  availabilityNote?: string;
}

interface ShortcutGroup {
  title: string;
  icon: React.ReactNode;
  items: ShortcutItem[];
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose,
  hasActiveMission = false,
  hasReport = false,
}) => {
  if (!isOpen) return null;

  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
  const modKey = isMac ? '⌘' : 'Ctrl';

  const groups: ShortcutGroup[] = [
    {
      title: 'General & Overlays',
      icon: <Keyboard className="w-4 h-4 text-[#B48418]" />,
      items: [
        { keys: ['?'], description: 'Open or close this Overview of Keyboard Shortcuts' },
        { keys: [modKey, 'K'], description: 'Open or close PHOENIX Chat' },
        { keys: ['Esc'], description: 'Close the active overlay, chat drawer, or preview' },
      ],
    },
    {
      title: 'Workspace Navigation',
      icon: <Compass className="w-4 h-4 text-[#B48418]" />,
      items: [
        { keys: ['1'], description: 'Go to Home / Command Centre' },
        {
          keys: ['2'],
          description: 'Go to Execution Monitor',
          availabilityNote: hasActiveMission ? undefined : 'Available when a mission is active',
        },
        {
          keys: ['3'],
          description: 'Go to Verification Report & Results',
          availabilityNote: hasReport ? undefined : 'Available once results are ready',
        },
        { keys: ['H'], description: 'Open saved Projects & Mission History' },
      ],
    },
    {
      title: 'Execution & Form Controls',
      icon: <PlayCircle className="w-4 h-4 text-[#B48418]" />,
      items: [
        {
          keys: ['P'],
          description: 'Pause or Resume active mission execution',
          availabilityNote: hasActiveMission ? undefined : 'Requires active mission',
        },
        {
          keys: ['N'],
          description: 'Advance one step (Step Next) when paused',
          availabilityNote: hasActiveMission ? undefined : 'Requires paused mission',
        },
        {
          keys: [modKey, 'Enter'],
          description: 'Submit Goal Dashboard or Phase 1 Business Interview',
        },
      ],
    },
    {
      title: 'Chat & Clarification Inputs',
      icon: <MessageSquare className="w-4 h-4 text-[#B48418]" />,
      items: [
        { keys: ['Enter'], description: 'Send chat message or advance clarification step' },
        { keys: ['Shift', 'Enter'], description: 'Insert a new line in chat or goal input' },
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-neutral-950/50 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="keyboard-shortcuts-title"
    >
      <div
        className="w-full max-w-2xl bg-white border border-neutral-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[86vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 bg-white border-b border-neutral-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-[#C89B2B]/12 border border-[#C89B2B]/35 text-[#8B6608]">
              <Keyboard className="w-4 h-4" />
            </div>
            <div>
              <h3
                id="keyboard-shortcuts-title"
                className="font-editorial font-bold text-base sm:text-lg text-neutral-950"
              >
                Overview of Keyboard Shortcuts
              </h3>
              <p className="text-xs text-neutral-500">
                Available navigation and control keys across PHOENIX
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-neutral-500 hover:text-neutral-950 hover:bg-neutral-100 transition-colors cursor-pointer"
            aria-label="Close keyboard shortcuts overview"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 bg-neutral-50/50">
          {groups.map((group) => (
            <section
              key={group.title}
              className="bg-white border border-neutral-200 rounded-xl p-4 space-y-3 shadow-2xs"
            >
              <h4 className="font-semibold text-xs uppercase tracking-wider text-neutral-700 flex items-center gap-2 border-b border-neutral-100 pb-2">
                {group.icon}
                <span>{group.title}</span>
              </h4>
              <ul className="space-y-2.5">
                {group.items.map((item) => (
                  <li
                    key={item.description}
                    className="flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="text-neutral-800 leading-snug block">
                        {item.description}
                      </span>
                      {item.availabilityNote && (
                        <span className="text-[11px] text-neutral-400 block mt-0.5">
                          {item.availabilityNote}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {item.keys.map((key, kIdx) => (
                        <React.Fragment key={`${key}-${kIdx}`}>
                          {kIdx > 0 && <span className="text-neutral-400 text-[10px]">+</span>}
                          <kbd className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 text-[11px] font-mono font-semibold text-neutral-800 bg-neutral-100 border border-neutral-300 rounded-md shadow-[0_1px_0_rgba(0,0,0,0.08)]">
                            {key}
                          </kbd>
                        </React.Fragment>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="px-5 py-3.5 bg-white border-t border-neutral-200 flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
          <span>
            Single-key shortcuts are paused automatically while typing in text fields.
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            Close (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
