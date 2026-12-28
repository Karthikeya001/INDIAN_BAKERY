let sharedCtx = null;

/**
 * Unlocks or resumes the shared WebAudio context inside a user gesture handler.
 */
export async function unlockOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!sharedCtx) sharedCtx = new AudioCtx();
    if (sharedCtx.state === 'suspended') {
      await sharedCtx.resume();
    }
    return sharedCtx.state === 'running';
  } catch {
    return false;
  }
}

/**
 * Plays an unmistakable 3-note bakery counter bell chime (C6 -> E6 -> G6).
 * Returns false if browser autoplay policy is still suspending audio before first tap.
 */
export function playOrderChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;
    if (!sharedCtx) sharedCtx = new AudioCtx();
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    if (sharedCtx.state !== 'running') {
      return false;
    }

    const now = sharedCtx.currentTime;
    const notes = [
      { freq: 1046.5, start: 0, dur: 0.2 },
      { freq: 1318.5, start: 0.14, dur: 0.22 },
      { freq: 1567.98, start: 0.28, dur: 0.36 },
    ];

    for (const n of notes) {
      const osc = sharedCtx.createOscillator();
      const gain = sharedCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);
      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.exponentialRampToValueAtTime(0.36, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);
      osc.connect(gain);
      gain.connect(sharedCtx.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}
