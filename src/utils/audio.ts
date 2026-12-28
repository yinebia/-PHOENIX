/**
 * Futuristic Web Audio Synthesizer for PHOENIX HUD
 * Generates cyber tones using browser native Web Audio API (zero external assets).
 */

class SoundEngine {
  private ctx: AudioContext | null = null;
  private deviceUnavailable = false;
  public enabled: boolean = true;

  private withReadyContext(onReady: (ctx: AudioContext) => void) {
    if (!this.enabled || this.deviceUnavailable) return;
    if (typeof window === 'undefined') return;
    try {
      if (!this.ctx || this.ctx.state === 'closed') {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (!AudioCtx) return;
        this.ctx = new AudioCtx();
      }
      const ctx = this.ctx;
      if (!ctx) return;

      if (ctx.state === 'running') {
        onReady(ctx);
        return;
      }

      if (ctx.state === 'suspended') {
        const resumePromise = ctx.resume();
        if (resumePromise && typeof resumePromise.then === 'function') {
          resumePromise
            .then(() => {
              if (this.enabled && this.ctx === ctx && ctx.state === 'running') {
                onReady(ctx);
              }
            })
            .catch((err: any) => {
              const msg = String(err?.message || err || '').toLowerCase();
              if (msg.includes('audio device') || err?.name === 'NotReadableError') {
                this.deviceUnavailable = true;
              }
              try {
                ctx.close().catch(() => {});
              } catch {}
              if (this.ctx === ctx) {
                this.ctx = null;
              }
            });
        }
      }
    } catch {
      this.ctx = null;
    }
  }

  playStepStart() {
    this.withReadyContext((ctx) => {
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);

        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.15);
      } catch {
        // Ignore audio interruptions
      }
    });
  }

  playStepComplete() {
    this.withReadyContext((ctx) => {
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.setValueAtTime(880, now + 0.08); // A5

        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.25);
      } catch {
        // Ignore audio interruptions
      }
    });
  }

  playPause() {
    this.withReadyContext((ctx) => {
      try {
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();

        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.linearRampToValueAtTime(240, now + 0.15);

        gain.gain.setValueAtTime(0.03, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

        osc.connect(gain);
        gain.connect(ctx.destination);

        osc.start(now);
        osc.stop(now + 0.16);
      } catch {
        // Ignore audio interruptions
      }
    });
  }

  playSuccessFanfare() {
    this.withReadyContext((ctx) => {
      try {
        const notes = [523.25, 659.25, 783.99, 1046.5]; // C5, E5, G5, C6
        notes.forEach((freq, idx) => {
          const now = ctx.currentTime + idx * 0.08;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();

          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, now);

          gain.gain.setValueAtTime(0.05, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

          osc.connect(gain);
          gain.connect(ctx.destination);

          osc.start(now);
          osc.stop(now + 0.3);
        });
      } catch {
        // Ignore audio interruptions
      }
    });
  }
}

export const sounds = new SoundEngine();
