/**
 * Starts a timer that resists browser background-tab throttling by using a Web Worker
 * when available, falling back cleanly to window.setInterval in SSR / older environments.
 */
export function startBackgroundHeartbeatTimer(callback, intervalMs = 25000) {
  if (typeof window === 'undefined') return () => {};

  let worker = null;
  let workerUrl = '';
  let fallbackId = null;

  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined') {
      const code = `setInterval(() => postMessage('tick'), ${Math.max(5000, Number(intervalMs) || 25000)});`;
      workerUrl = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }));
      worker = new Worker(workerUrl);
      worker.onmessage = () => callback();
      return () => {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        try {
          URL.revokeObjectURL(workerUrl);
        } catch {
          // ignore
        }
      };
    }
  } catch {
    // Fallback to standard setInterval if CSP/sandbox blocks Blob Workers
  }

  fallbackId = window.setInterval(callback, intervalMs);
  return () => {
    window.clearInterval(fallbackId);
  };
}
