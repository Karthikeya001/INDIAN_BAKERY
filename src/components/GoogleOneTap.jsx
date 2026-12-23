import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, LogOut, ShieldCheck } from 'lucide-react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

/**
 * Google One Tap Sign-In backed by server-verified HttpOnly signed cookies (/api/auth/*).
 * Always visible in the header (desktop + mobile) with clear signed-in indicator.
 */
export default function GoogleOneTap({ user, onAuthChange, promptEnabled = true }) {
  const buttonRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || user) return;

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
  }, [user, onAuthChange, promptEnabled]);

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

  if (user) {
    return (
      <div className="relative">
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className="flex min-h-[40px] items-center gap-2 rounded-full border border-emerald-600/45 bg-emerald-500/12 py-1 pr-3 pl-1 text-xs font-bold text-[var(--ink)] shadow-sm transition hover:bg-emerald-500/20"
          title={`Signed in as ${user.email}`}
          aria-label={`Signed in as ${user.name}`}
        >
          <span className="relative shrink-0">
            {user.picture ? (
              <img
                src={user.picture}
                alt={user.name}
                referrerPolicy="no-referrer"
                className="h-7 w-7 rounded-full object-cover ring-2 ring-emerald-500"
              />
            ) : (
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-emerald-600 text-[11px] font-extrabold text-white">
                {(user.givenName || user.name || 'G')[0]}
              </span>
            )}
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[var(--canvas)]"
            />
          </span>
          <div className="hidden text-left sm:block">
            <span className="block max-w-[115px] truncate leading-tight">
              {user.givenName || user.name}
            </span>
            <span className="block max-w-[115px] truncate text-[10px] font-medium text-[var(--ink-muted)] leading-tight">
              {user.email}
            </span>
          </div>
          <span className="max-w-[78px] truncate sm:hidden">
            {user.givenName || user.name}
          </span>
          <CheckCircle2 className="hidden h-3.5 w-3.5 shrink-0 text-emerald-600 sm:block" />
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
