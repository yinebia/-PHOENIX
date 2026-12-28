/**
 * Browser Web Speech API manager for PHOENIX conversational response playback.
 * Strips UI labels/markdown/HTML noise and degrades gracefully when speechSynthesis is unsupported.
 */

export type SpeechStatus = 'idle' | 'playing' | 'paused' | 'error';

export interface SpeechQueueItem {
  id: string;
  label?: string;
  text: string;
}

export interface SpeechState {
  supported: boolean;
  status: SpeechStatus;
  activeId: string | null;
  lastPlayedId: string | null;
  isSequence: boolean;
  queueIndex: number;
  queueTotal: number;
  error: string | null;
}

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Strips markdown symbols, HTML tags, URLs, and internal telemetry tags while preserving
 * natural sentence boundaries at line breaks and bullets so audio reads smoothly without cutting off.
 */
export function sanitizeTextForSpeech(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\[(?:REAL TOOL EXECUTION|LIVE AI REASONING|AUDITED V2|SIMULATED|APPROVAL_GATE|RETRY|ERROR)[^\]]*\]/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, 'link')
    .replace(/(^|\n)\s*#{1,6}\s+/g, '$1')
    .replace(/(^|\n)\s*(?:[-*•]|\d+\.)\s+/g, '$1')
    .replace(/([a-zA-Z0-9)"'])\n+(?=[a-zA-Z0-9#*(])/g, '$1. ')
    .replace(/[`*_~>|]/g, ' ')
    .replace(/\(\s*illustrative example\s*\)s\b/gi, 'illustrative examples')
    .replace(/\(\s*estimated projection\s*\)s\b/gi, 'estimated projections')
    .replace(/\s+/g, ' ')
    .trim();
}

type Listener = (state: SpeechState) => void;

class PhoenixSpeechController {
  private listeners = new Set<Listener>();
  private queue: SpeechQueueItem[] = [];
  private currentIndex = -1;
  private lastPlayedItem: SpeechQueueItem | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private startTimer: ReturnType<typeof setTimeout> | null = null;
  private playSessionId = 0;
  private state: SpeechState = {
    supported: isSpeechSupported(),
    status: 'idle',
    activeId: null,
    lastPlayedId: null,
    isSequence: false,
    queueIndex: 0,
    queueTotal: 0,
    error: null,
  };

  getState(): SpeechState {
    return { ...this.state, supported: isSpeechSupported() };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(patch: Partial<SpeechState>) {
    this.state = {
      ...this.state,
      ...patch,
      supported: isSpeechSupported(),
    };
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private splitLongSentence(sentence: string, maxLen = 175): string[] {
    if (sentence.length <= maxLen) return [sentence];
    const parts: string[] = [];
    let remaining = sentence.trim();
    while (remaining.length > maxLen) {
      const slice = remaining.slice(0, maxLen);
      let splitAt = Math.max(slice.lastIndexOf('; '), slice.lastIndexOf(': '), slice.lastIndexOf(', '));
      if (splitAt < Math.floor(maxLen * 0.4)) {
        splitAt = slice.lastIndexOf(' ');
      }
      if (splitAt <= 0) {
        splitAt = maxLen;
      } else {
        splitAt += 1;
      }
      const chunk = remaining.slice(0, splitAt).trim();
      if (chunk) parts.push(chunk);
      remaining = remaining.slice(splitAt).trim();
    }
    if (remaining) parts.push(remaining);
    return parts;
  }

  private chunkSpeechItem(item: SpeechQueueItem): SpeechQueueItem[] {
    const clean = sanitizeTextForSpeech(item.text);
    if (!clean) return [];

    // Split strictly sentence-by-sentence at '.', '?', '!' so mobile/desktop browsers never time out mid-utterance
    const rawSentences = clean.match(/[^.!?]+(?:[.!?]+(?:\s+|$)|$)/g) || [clean];
    const chunks: SpeechQueueItem[] = [];
    for (const rawSentence of rawSentences) {
      const sentence = rawSentence.trim();
      if (!sentence) continue;
      for (const piece of this.splitLongSentence(sentence, 175)) {
        chunks.push({ id: item.id, label: item.label, text: piece });
      }
    }
    return chunks.length > 0 ? chunks : [{ ...item, text: clean }];
  }

  speakSingle(item: SpeechQueueItem) {
    this.lastPlayedItem = item;
    const chunks = this.chunkSpeechItem(item);
    if (chunks.length === 0) {
      this.emit({
        status: 'error',
        activeId: null,
        error: 'Wait until the full response finishes before playing audio.',
      });
      return;
    }
    this.startQueue(chunks, false);
  }

  replay(item?: SpeechQueueItem) {
    const target = item || this.lastPlayedItem;
    if (!target) return;
    this.lastPlayedItem = target;
    const chunks = this.chunkSpeechItem(target);
    if (chunks.length === 0) return;
    this.startQueue(chunks, false);
  }

  speakSequence(items: SpeechQueueItem[]) {
    const valid = items
      .filter((i) => sanitizeTextForSpeech(i.text).length > 0)
      .flatMap((i) => this.chunkSpeechItem(i));
    if (valid.length === 0) {
      this.emit({
        status: 'error',
        error: 'No readable AI response text available in this mission yet.',
      });
      return;
    }
    this.lastPlayedItem = items[0];
    this.startQueue(valid, true);
  }

  private startQueue(items: SpeechQueueItem[], isSequence: boolean) {
    if (!isSpeechSupported()) {
      this.emit({
        status: 'error',
        activeId: null,
        error: 'Browser speech synthesis is unavailable in this environment.',
      });
      return;
    }

    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    this.playSessionId += 1;
    const sessionId = this.playSessionId;
    this.activeUtterance = null;

    try {
      window.speechSynthesis.cancel();
    } catch {}

    this.queue = items;
    this.currentIndex = 0;

    const primaryId = items[0]?.id || null;
    this.emit({
      status: 'playing',
      activeId: primaryId,
      lastPlayedId: primaryId,
      isSequence,
      queueIndex: 1,
      queueTotal: items.length,
      error: null,
    });

    // Small delay after cancel() prevents Chrome/Safari from dropping the first utterance
    this.startTimer = setTimeout(() => {
      this.startTimer = null;
      if (this.playSessionId !== sessionId) return;
      this.playItemAtIndex(0, isSequence, sessionId);
    }, 45);
  }

  private playItemAtIndex(idx: number, isSequence: boolean, sessionId: number) {
    if (this.playSessionId !== sessionId) return;
    if (idx < 0 || idx >= this.queue.length) {
      this.activeUtterance = null;
      this.queue = [];
      this.currentIndex = -1;
      this.emit({
        status: 'idle',
        activeId: null,
        isSequence: false,
        queueIndex: 0,
        queueTotal: 0,
        error: null,
      });
      return;
    }

    const item = this.queue[idx];
    const cleanText = item.text.trim();
    if (!cleanText) {
      this.currentIndex = idx + 1;
      this.playItemAtIndex(idx + 1, isSequence, sessionId);
      return;
    }

    try {
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.rate = 1.0;
      utterance.pitch = 1.0;
      this.activeUtterance = utterance;

      utterance.onstart = () => {
        if (this.playSessionId !== sessionId) return;
        this.lastPlayedItem = item;
        this.emit({
          status: 'playing',
          activeId: item.id,
          lastPlayedId: item.id,
          isSequence,
          queueIndex: idx + 1,
          queueTotal: this.queue.length,
          error: null,
        });
      };

      utterance.onend = () => {
        if (this.playSessionId !== sessionId || this.currentIndex !== idx) return;
        const nextIdx = idx + 1;
        if (nextIdx < this.queue.length) {
          this.currentIndex = nextIdx;
          this.playItemAtIndex(nextIdx, isSequence, sessionId);
        } else {
          this.stop();
        }
      };

      utterance.onerror = (evt: any) => {
        if (this.playSessionId !== sessionId) return;
        if (evt?.error === 'canceled' || evt?.error === 'interrupted') return;
        this.activeUtterance = null;
        this.queue = [];
        this.currentIndex = -1;
        this.emit({
          status: 'error',
          activeId: null,
          isSequence: false,
          queueIndex: 0,
          queueTotal: 0,
          error: `Audio playback unavailable (${evt?.error || 'speech synthesis error'}).`,
        });
      };

      this.lastPlayedItem = item;
      this.emit({
        status: 'playing',
        activeId: item.id,
        lastPlayedId: item.id,
        isSequence,
        queueIndex: idx + 1,
        queueTotal: this.queue.length,
        error: null,
      });
      window.speechSynthesis.speak(utterance);
    } catch (err: any) {
      this.activeUtterance = null;
      this.emit({
        status: 'error',
        activeId: null,
        error: err?.message || 'Unable to start speech playback.',
      });
    }
  }

  pause() {
    if (!isSpeechSupported() || this.state.status !== 'playing') return;
    try {
      window.speechSynthesis.pause();
      this.emit({ status: 'paused' });
    } catch {}
  }

  resume() {
    if (!isSpeechSupported() || this.state.status !== 'paused') return;
    try {
      window.speechSynthesis.resume();
      this.emit({ status: 'playing' });
    } catch {}
  }

  stop() {
    if (this.startTimer) {
      clearTimeout(this.startTimer);
      this.startTimer = null;
    }
    this.playSessionId += 1;
    this.activeUtterance = null;
    this.queue = [];
    this.currentIndex = -1;
    if (isSpeechSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    this.emit({
      status: 'idle',
      activeId: null,
      isSequence: false,
      queueIndex: 0,
      queueTotal: 0,
      error: null,
    });
  }
}

export const speechController = new PhoenixSpeechController();

export type VoiceInputStatus = 'idle' | 'listening' | 'error';

export function isVoiceInputSupported(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as any;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export interface VoiceInputController {
  start: () => boolean;
  stop: () => void;
}

export function createVoiceInputController(callbacks: {
  onTranscript: (text: string, isFinal: boolean) => void;
  onStatusChange?: (status: VoiceInputStatus) => void;
  onError?: (friendlyMessage: string) => void;
}): VoiceInputController {
  let recognition: any = null;
  let active = false;

  const stop = () => {
    active = false;
    try {
      recognition?.stop?.();
    } catch {}
    callbacks.onStatusChange?.('idle');
  };

  const start = (): boolean => {
    if (!isVoiceInputSupported()) {
      callbacks.onStatusChange?.('error');
      callbacks.onError?.('Voice input is not supported in this browser.');
      return false;
    }

    try {
      const w = window as any;
      const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;
      recognition = new SpeechRec();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'en-US';

      recognition.onstart = () => {
        active = true;
        callbacks.onStatusChange?.('listening');
      };

      recognition.onresult = (event: any) => {
        let finalChunk = '';
        let interimChunk = '';
        for (let i = event.resultIndex || 0; i < (event.results?.length || 0); i++) {
          const res = event.results[i];
          const transcript = String(res?.[0]?.transcript || '').trim();
          if (!transcript) continue;
          if (res.isFinal) {
            finalChunk = finalChunk ? `${finalChunk} ${transcript}` : transcript;
          } else {
            interimChunk = interimChunk ? `${interimChunk} ${transcript}` : transcript;
          }
        }
        if (finalChunk) {
          callbacks.onTranscript(finalChunk, true);
        } else if (interimChunk) {
          callbacks.onTranscript(interimChunk, false);
        }
      };

      recognition.onerror = (event: any) => {
        active = false;
        const code = String(event?.error || '');
        if (code === 'aborted' || code === 'no-speech') {
          callbacks.onStatusChange?.('idle');
          return;
        }
        callbacks.onStatusChange?.('error');
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          callbacks.onError?.('Microphone permission was declined. Please allow microphone access to dictate your goal.');
        } else {
          callbacks.onError?.('Voice dictation could not start right now. You can type your goal instead.');
        }
      };

      recognition.onend = () => {
        if (active) {
          active = false;
          callbacks.onStatusChange?.('idle');
        }
      };

      recognition.start();
      return true;
    } catch {
      active = false;
      callbacks.onStatusChange?.('error');
      callbacks.onError?.('Voice dictation is unavailable right now. You can type your goal instead.');
      return false;
    }
  };

  return { start, stop };
}

