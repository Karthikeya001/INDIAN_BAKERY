import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import OwnerPwa from '../components/OwnerPwa';
import '../index.css';

function OwnerRoot() {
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
      <div className="flex min-h-screen items-center justify-center bg-[#17120F] text-xs font-extrabold text-[#F2B400]">
        Loading IB Owner...
      </div>
    );
  }

  return (
    <OwnerPwa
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
    <OwnerRoot />
  </React.StrictMode>
);
