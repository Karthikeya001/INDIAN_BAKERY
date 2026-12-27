import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, LayoutDashboard, LogOut, ShieldCheck } from 'lucide-react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

/**
 * Google One Tap Sign-In backed by server-verified HttpOnly signed cookies (/api/auth/*).
 * Always visible in the header (desktop + mobile) with clear signed-in indicator.
 */
export default function GoogleOneTap({ user, onAuthChange, promptEnabled = true, onOpenAdmin, reauthMode = false }) {
  const buttonRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || (user && !reauthMode)) return;

    let cancelled = false;

    const handleCredentialResponse = async (response) => {
      if (!response?.credential) return;
      setSigningIn(true);
      setStatusError('');
      try {
        const res = await fetch('/api/auth/google', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ credential: response.credential }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.user) {
          setStatusError(data.error || 'Could not sign in right now.');
          return;
        }
        onAuthChange(data.user);
      } catch {
        setStatusError('Network error while signing in.');
      } finally {
        setSigningIn(false);
      }
    };

    const initGsi = () => {
      if (cancelled || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredentialResponse,
        auto_select: false,
        cancel_on_tap_outside: true,
        context: 'signin',
        itp_support: true,
      });

      if (buttonRef.current) {
        buttonRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(buttonRef.current, {
          theme: 'outline',
          size: 'medium',
          shape: 'pill',
          text: 'signin',
        });
      }

      if (promptEnabled) {
        window.google.accounts.id.prompt();
      }
    };

    if (window.google?.accounts?.id) {
      initGsi();
    } else {
      const existingScript = document.querySelector('script[data-gsi-client]');
      if (existingScript) {
        existingScript.addEventListener('load', initGsi, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.gsiClient = 'true';
        script.onload = initGsi;
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [user, onAuthChange, promptEnabled, reauthMode]);

  const handleSignOut = async () => {
    setMenuOpen(false);
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } catch {
      // Clear local UI state even if offline
    }
    if (window.google?.accounts?.id) {
      window.google.accounts.id.disableAutoSelect();
    }
    onAuthChange(null);
  };

  if (!GOOGLE_CLIENT_ID) {
    return null;
  }

  if (user && !reauthMode) {
    return (
      <div className="relative">
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--surface)] transition hover:opacity-85"
          aria-label="Account options"
        >
          {user.picture ? (
            <img
              src={user.picture}
              alt="Account"
              referrerPolicy="no-referrer"
              className="h-8 w-8 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0E0C0E] text-xs font-extrabold text-white">
              {(user.givenName || user.name || 'G')[0]}
            </span>
          )}
        </button>

        {menuOpen && (
          <div className="absolute right-0 z-50 mt-2 w-64 rounded-[20px] bg-[var(--card)] p-3.5 text-left soft-card-shadow">
            <div className="flex items-start gap-2.5 border-b border-black/10 pb-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="text-[10px] font-extrabold tracking-wider text-emerald-600 uppercase">
                  Signed in with Google
                </p>
                <p className="mt-0.5 truncate text-xs font-bold text-[var(--ink)]">{user.name}</p>
                <p className="truncate text-[11px] text-[var(--ink-muted)]">{user.email}</p>
                {user.isOwner && (
                  <span className="mt-1.5 inline-block rounded-full bg-[#F2B400] px-2 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                    Verified Owner
                  </span>
                )}
              </div>
            </div>
            {user.isOwner && onOpenAdmin && (
              <button
                onClick={() => {
                  setMenuOpen(false);
                  onOpenAdmin();
                }}
                className="mt-2.5 flex min-h-[40px] w-full items-center gap-2 rounded-[12px] bg-[#0E0C0E] px-2.5 text-xs font-bold text-white transition hover:opacity-90"
              >
                <LayoutDashboard className="h-3.5 w-3.5 text-[#F2B400]" />
                <span>Open Owner Console</span>
              </button>
            )}
            <button
              onClick={handleSignOut}
              className="mt-2.5 flex min-h-[40px] w-full items-center gap-2 rounded-[12px] px-2.5 text-xs font-bold text-red-600 transition hover:bg-red-500/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="relative flex items-center gap-1.5 px-1">
      <div
        ref={buttonRef}
        className={`flex items-center ${signingIn ? 'pointer-events-none opacity-60' : ''}`}
      />
      {statusError && (
        <div
          role="alert"
          className="absolute top-12 right-0 z-50 w-60 rounded-[14px] bg-red-600 px-3 py-2 text-[11px] font-bold text-white shadow-xl"
        >
          {statusError}
        </div>
      )}
    </div>
  );
}
