import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import CounterPwa from '../components/CounterPwa';
import '../index.css';

function CounterRoot() {
  const [user, setUser] = useState(null);
  const [authMeta, setAuthMeta] = useState({ authConfigured: true, ownerConfigured: true });
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    fetch('/api/auth/me', { credentials: 'include', cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d) => {
        if (typeof d?.authConfigured === 'boolean' || typeof d?.ownerConfigured === 'boolean') {
          setAuthMeta({
            authConfigured: d.authConfigured !== false,
            ownerConfigured: d.ownerConfigured !== false,
          });
        }
        setUser(d?.user || null);
      })
      .catch(() => {})
      .finally(() => setBooted(true));
  }, []);

  if (!booted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#0B2219] text-xs font-extrabold text-emerald-300">
        Loading IB Counter...
      </div>
    );
  }

  return (
    <CounterPwa
      user={user}
      authMeta={authMeta}
      onAuthChange={setUser}
      onBackToStore={() => {
        window.location.href = '/';
      }}
    />
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <CounterRoot />
  </React.StrictMode>
);
