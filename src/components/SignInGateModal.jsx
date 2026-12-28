import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Check, CheckCircle2, Copy, ExternalLink, Lock, MessageCircle, X } from 'lucide-react';
import { detectInAppBrowserName } from '../utils/browserEnv';
import { EASE_OUT, PRESS_TAP } from '../utils/motion';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

/**
 * Clean 1-Tap Google Sign-In modal shown when a guest clicks any WhatsApp action.
 * Automatically prompts Google One Tap AND renders an inline Sign-In button as instant fallback
 * (useful on browsers like Brave or mobile where the floating One Tap card may be suppressed).
 */
export default function SignInGateModal({ onClose, onSignedIn }) {
  const prefersReduced = useReducedMotion();
  const btnContainerRef = useRef(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const inAppBrowser = detectInAppBrowserName();

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      setErrorMsg('Google Sign-In is not configured yet (missing VITE_GOOGLE_CLIENT_ID).');
      return;
    }

    let cancelled = false;

    const handleCredential = async (response) => {
      if (!response?.credential) return;
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ credential: response.credential }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.user) {
          setErrorMsg(data.error || 'Could not verify your Google account. Please try again.');
          return;
        }
        onSignedIn(data.user);
      } catch {
        setErrorMsg('Network error while verifying Google sign-in.');
      } finally {
        setLoading(false);
      }
    };

    const renderGate = () => {
      if (cancelled || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredential,
        auto_select: false,
        cancel_on_tap_outside: true,
        context: 'signin',
        itp_support: true,
      });

      if (btnContainerRef.current) {
        btnContainerRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(btnContainerRef.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'pill',
          text: 'continue_with',
          width: 280,
        });
      }

      // Trigger the native Google One Tap prompt immediately
      window.google.accounts.id.prompt();
    };

    if (window.google?.accounts?.id) {
      renderGate();
    } else {
      const existing = document.querySelector('script[data-gsi-client]');
      if (existing) {
        existing.addEventListener('load', renderGate, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.gsiClient = 'true';
        script.onload = renderGate;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [onSignedIn]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-[65] flex items-end justify-center overscroll-contain bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sign in with Google to send WhatsApp order"
    >
      <motion.div
        initial={prefersReduced ? { opacity: 0 } : { y: 30, scale: 0.96, opacity: 0 }}
        animate={{ y: 0, scale: 1, opacity: 1 }}
        exit={prefersReduced ? { opacity: 0 } : { y: 20, opacity: 0 }}
        transition={{ duration: 0.35, ease: EASE_OUT }}
        className="w-full max-w-md rounded-t-[32px] bg-[var(--canvas)] p-6 text-[var(--ink)] shadow-2xl sm:rounded-[32px]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-[11px] font-extrabold text-emerald-700 uppercase">
            <Lock className="h-3.5 w-3.5" />
            <span>Quick 1-Tap Verification</span>
          </div>
          <motion.button
            whileTap={PRESS_TAP}
            onClick={onClose}
            aria-label="Close sign in prompt"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--card)] soft-card-shadow"
          >
            <X className="h-5 w-5" />
          </motion.button>
        </div>

        <h2 className="font-display mt-3 text-2xl uppercase">
          1-Tap Google Sign-In to Place Order
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          No OTP needed. Signing in once verifies real table &amp; counter orders, keeps your
          Loyalty stamps safe, and sends your order straight to the kitchen counter.
        </p>

        <div className="mt-4 space-y-2 rounded-[18px] bg-[var(--card)] p-3.5 text-xs soft-card-shadow">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>Auto-fills your name &amp; saves your VIP Stamp progress</span>
          </div>
          <div className="flex items-center gap-2 font-semibold">
            <Lock className="h-4 w-4 shrink-0 text-emerald-600" />
            <span>Sends your order directly to the Bakery Counter</span>
          </div>
        </div>

        <div className="mt-5 flex flex-col items-center gap-3">
          {inAppBrowser && (
            <div
              role="alert"
              className="w-full rounded-[16px] border border-amber-500/45 bg-amber-500/12 p-3.5 text-left text-xs text-amber-950"
            >
              <p className="flex items-center gap-1.5 font-extrabold text-amber-900">
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span>Open in Chrome or Safari first</span>
              </p>
              <p className="mt-1 leading-relaxed">
                Google Sign-In often blocks {inAppBrowser}&apos;s built-in browser. Tap{' '}
                <strong>⋮</strong> or <strong>Share → Open in Chrome / Safari</strong>, then sign
                in.
              </p>
              <button
                type="button"
                onClick={handleCopyUrl}
                className="mt-2.5 inline-flex min-h-[34px] items-center gap-1.5 rounded-full bg-amber-900 px-3 text-[11px] font-bold text-white"
              >
                {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedLink ? 'Link Copied!' : 'Copy Site Link'}</span>
              </button>
            </div>
          )}

          <div
            ref={btnContainerRef}
            className={`flex min-h-[44px] items-center justify-center ${
              loading ? 'pointer-events-none opacity-60' : ''
            }`}
          />

          {loading && (
            <p className="text-xs font-bold text-[var(--accent)]">
              Verifying with Google...
            </p>
          )}

          {errorMsg && (
            <p
              role="alert"
              className="w-full rounded-[14px] bg-red-500/15 px-3.5 py-2.5 text-center text-xs font-bold text-red-700"
            >
              {errorMsg}
            </p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
