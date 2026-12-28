import React, { useState } from 'react';
import {
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  Volume2,
  Pause,
  Play,
  Square,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import { ResponseFeedbackRating } from '../types/agent';
import { SpeechState } from '../utils/speech';

interface ResponseActionBarProps {
  responseId: string;
  missionId: string;
  label?: string;
  textToCopy: string;
  textToSpeak?: string;
  currentRating?: ResponseFeedbackRating | null;
  onRate?: (
    responseId: string,
    rating: ResponseFeedbackRating | null,
    label?: string,
    snippet?: string
  ) => void;
  speechState: SpeechState;
  disabled?: boolean;
  onSpeak?: (responseId: string, text: string, label?: string) => void;
  onPauseSpeech?: () => void;
  onResumeSpeech?: () => void;
  onStopSpeech?: () => void;
  onReplaySpeech?: (responseId: string, text: string, label?: string) => void;
  borderless?: boolean;
}

export const ResponseActionBar: React.FC<ResponseActionBarProps> = ({
  responseId,
  label = 'AI Output',
  textToCopy,
  textToSpeak,
  currentRating,
  onRate,
  speechState,
  disabled = false,
  onSpeak,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
  onReplaySpeech,
  borderless = false,
}) => {
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');
  const speakableText = textToSpeak ?? textToCopy;
  const isAudioDisabled = disabled || !speakableText.trim();
  const isThisActive = speechState.activeId === responseId;
  const isPlayingThis = isThisActive && speechState.status === 'playing';
  const isPausedThis = isThisActive && speechState.status === 'paused';
  const wasPlayedRecently = speechState.lastPlayedId === responseId && !isThisActive;

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      if (!navigator?.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(textToCopy);
      setCopyState('copied');
      setTimeout(() => setCopyState('idle'), 2000);
    } catch {
      setCopyState('error');
      setTimeout(() => setCopyState('idle'), 2500);
    }
  };

  const handleVote = (e: React.MouseEvent, target: ResponseFeedbackRating) => {
    e.stopPropagation();
    if (!onRate) return;
    const nextRating = currentRating === target ? null : target;
    onRate(responseId, nextRating, label, textToCopy.slice(0, 140));
  };

  const handleReplay = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onReplaySpeech) {
      onReplaySpeech(responseId, speakableText, label);
    } else {
      onSpeak?.(responseId, speakableText, label);
    }
  };

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 text-xs ${
        borderless ? 'pt-0.5' : 'pt-2.5 mt-2.5 border-t border-neutral-200'
      }`}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {/* Copy Control */}
        <button
          type="button"
          onClick={handleCopy}
          title="Copy response"
          className={`px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
            copyState === 'copied'
              ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-medium'
              : copyState === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-700'
              : 'bg-white border-neutral-200 text-neutral-600 hover:text-neutral-950 hover:border-neutral-300 hover:bg-neutral-50'
          }`}
        >
          {copyState === 'copied' ? (
            <>
              <Check className="w-3.5 h-3.5" />
              <span>Copied</span>
            </>
          ) : copyState === 'error' ? (
            <>
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Copy Failed</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>Copy</span>
            </>
          )}
        </button>

        {/* Listen / Pause / Resume / Stop / Replay Controls */}
        {!speechState.supported ? (
          <button
            type="button"
            disabled
            title="Voice playback is not supported in this browser"
            className="px-2.5 py-1 rounded-lg border bg-neutral-50 border-neutral-200 text-neutral-400 flex items-center gap-1.5 cursor-not-allowed whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Voice unavailable</span>
          </button>
        ) : isPlayingThis ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onPauseSpeech?.();
              }}
              className="px-2.5 py-1 rounded-lg border bg-[#C89B2B]/12 border-[#C89B2B]/50 text-[#8B6608] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStopSpeech?.();
              }}
              className="px-2.5 py-1 rounded-lg border bg-white border-neutral-200 text-neutral-700 hover:text-rose-700 hover:border-rose-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3" />
              <span>Stop</span>
            </button>
            <button
              type="button"
              onClick={handleReplay}
              className="px-2.5 py-1 rounded-lg border bg-white border-neutral-200 text-neutral-600 hover:text-neutral-950 hover:border-neutral-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Replay</span>
            </button>
          </div>
        ) : isPausedThis ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onResumeSpeech?.();
              }}
              className="px-2.5 py-1 rounded-lg border bg-[#C89B2B]/12 border-[#C89B2B]/50 text-[#8B6608] font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStopSpeech?.();
              }}
              className="px-2.5 py-1 rounded-lg border bg-white border-neutral-200 text-neutral-700 hover:text-rose-700 hover:border-rose-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Square className="w-3 h-3" />
              <span>Stop</span>
            </button>
            <button
              type="button"
              onClick={handleReplay}
              className="px-2.5 py-1 rounded-lg border bg-white border-neutral-200 text-neutral-600 hover:text-neutral-950 hover:border-neutral-300 flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Replay</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isAudioDisabled}
              onClick={(e) => {
                e.stopPropagation();
                if (isAudioDisabled) return;
                onSpeak?.(responseId, speakableText, label);
              }}
              className="px-2.5 py-1 rounded-lg border bg-white border-neutral-200 text-neutral-600 hover:text-neutral-950 hover:border-[#C89B2B]/60 hover:bg-[#C89B2B]/5 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <Volume2 className="w-3.5 h-3.5 text-[#B48418]" />
              <span>{disabled ? 'Finishing...' : 'Listen'}</span>
            </button>
            {wasPlayedRecently && !disabled && (
              <button
                type="button"
                disabled={isAudioDisabled}
                onClick={handleReplay}
                className="px-2.5 py-1 rounded-lg border bg-white border-neutral-200 text-neutral-600 hover:text-neutral-950 hover:border-[#C89B2B]/60 flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3 text-[#B48418]" />
                <span>Replay</span>
              </button>
            )}
          </div>
        )}

        {/* Like & Dislike Quality Feedback Controls */}
        {onRate && (
          <div className="flex items-center gap-1" role="group" aria-label={`Feedback for ${label}`}>
            <button
              type="button"
              onClick={(e) => handleVote(e, 'up')}
              aria-pressed={currentRating === 'up'}
              title="Helpful response"
              className={`px-2 py-1 rounded-lg border flex items-center gap-1 transition-colors cursor-pointer ${
                currentRating === 'up'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-800 font-medium'
                  : 'bg-white border-neutral-200 text-neutral-500 hover:text-emerald-700 hover:border-emerald-300'
              }`}
            >
              <ThumbsUp className="w-3.5 h-3.5" />
              {currentRating === 'up' && <span>Liked</span>}
            </button>
            <button
              type="button"
              onClick={(e) => handleVote(e, 'down')}
              aria-pressed={currentRating === 'down'}
              title="Needs improvement"
              className={`px-2 py-1 rounded-lg border flex items-center gap-1 transition-colors cursor-pointer ${
                currentRating === 'down'
                  ? 'bg-rose-50 border-rose-300 text-rose-700 font-medium'
                  : 'bg-white border-neutral-200 text-neutral-500 hover:text-rose-700 hover:border-rose-300'
              }`}
            >
              <ThumbsDown className="w-3.5 h-3.5" />
              {currentRating === 'down' && <span>Flagged</span>}
            </button>
          </div>
        )}
      </div>

      {isThisActive && (
        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#8B6608]">
          <span
            className={`w-1.5 h-1.5 rounded-full bg-[#C89B2B] ${
              speechState.status === 'playing' ? 'animate-pulse' : ''
            }`}
          />
          {speechState.status === 'playing' ? 'Speaking aloud...' : 'Playback paused'}
        </span>
      )}
    </div>
  );
};
