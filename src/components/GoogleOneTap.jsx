import React, { useEffect, useRef, useState } from 'react';
import { LogOut, UserCheck } from 'lucide-react';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

/**
 * Google One Tap Sign-In backed by server-verified HttpOnly signed cookies (/api/auth/*).
 * Never stores tokens in localStorage or trusts client-decoded JWTs.
 */
export default function GoogleOneTap({ user, onAuthChange, promptEnabled = true }) {
  const buttonRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  // Initialize Google Identity Services when client ID is configured & user is signed out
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

  // Hide gracefully when no Client ID has been configured yet
  if (!GOOGLE_CLIENT_ID) {
    return null;
  }

  if (user) {
    return (
      <div className="relative">
        <button
          onClick={() => setMenuOpen((o) => !o)}
          className="flex min-h-[40px] items-center gap-2 rounded-full bg-[var(--surface)] py-1 pr-3 pl-1 text-xs font-bold text-[var(--ink)] transition hover:opacity-90"
          title={user.email}
        >
          {user.picture ? (
            <img
              src={user.picture}
              alt=""
              referrerPolicy="no-referrer"
              className="h-7 w-7 rounded-full object-cover"
            />
          ) : (
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0E0C0E] text-[11px] font-bold text-white">
              {(user.givenName || 'G')[0]}
            </span>
          )}
          <span className="hidden max-w-[90px] truncate sm:inline">{user.givenName}</span>
        </button>

        {menuOpen && (
          <div className="absolute right-0 z-50 mt-2 w-56 rounded-[18px] bg-[var(--card)] p-3 text-left soft-card-shadow">
            <div className="flex items-center gap-2 border-b border-black/8 pb-2.5">
              <UserCheck className="h-4 w-4 shrink-0 text-emerald-600" />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[var(--ink)]">{user.name}</p>
                <p className="truncate text-[11px] text-[var(--ink-muted)]">{user.email}</p>
                {user.isOwner && (
                  <span className="mt-1 inline-block rounded-full bg-[#F2B400] px-2 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                    Verified Owner
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={handleSignOut}
              className="mt-2 flex min-h-[38px] w-full items-center gap-2 rounded-[12px] px-2.5 text-xs font-bold text-red-600 transition hover:bg-red-500/10"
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
    <div className="flex items-center gap-1.5">
      <div
        ref={buttonRef}
        className={`hidden sm:block ${signingIn ? 'opacity-60 pointer-events-none' : ''}`}
      />
      {statusError && (
        <span className="sr-only" role="alert">
          {statusError}
        </span>
      )}
    </div>
  );
}
