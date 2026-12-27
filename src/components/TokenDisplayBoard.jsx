import React, { useEffect, useRef, useState } from 'react';
import { Bell, ChefHat, Clock, Flame, PackageCheck, RefreshCw, Volume2, VolumeX } from 'lucide-react';
import { playOrderChime } from '../utils/sound';

export default function TokenDisplayBoard({ onBackToStore }) {
  const [board, setBoard] = useState([]);
  const [shopName, setShopName] = useState('INDIAN BAKERY');
  const [freshBatch, setFreshBatch] = useState({ label: '', until: null });
  const [soundOn, setSoundOn] = useState(true);
  const [lastSync, setLastSync] = useState(null);
  const [loading, setLoading] = useState(true);
  const prevReadyIdsRef = useRef(new Set());

  const fetchBoard = async () => {
    try {
      const res = await fetch('/api/store?tokenBoard=1', { cache: 'no-store' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.tokenBoard)) {
        setBoard(data.tokenBoard);
        if (data.shopName) setShopName(data.shopName);
        setFreshBatch({
          label: data.freshBatchLabel || '',
          until: data.freshBatchUntil || null,
        });
        setLastSync(new Date());

        const readyIds = new Set(
          data.tokenBoard.filter((o) => o.status === 'ready').map((o) => o.id)
        );
        const newlyReady = Array.from(readyIds).some((id) => !prevReadyIdsRef.current.has(id));
        if (newlyReady && prevReadyIdsRef.current.size > 0 && soundOn) {
          playOrderChime();
        }
        prevReadyIdsRef.current = readyIds;
      }
    } catch {
      // ignore transient poll glitch
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBoard();
    const id = setInterval(fetchBoard, 6000);
    return () => clearInterval(id);
  }, [soundOn]);

  const preparing = board.filter((o) => o.status === 'accepted' || o.status === 'preparing');
  const ready = board.filter((o) => o.status === 'ready');

  const batchActive =
    freshBatch.label && freshBatch.until && new Date(freshBatch.until).getTime() > Date.now();

  return (
    <div className="min-h-screen bg-[#120E0C] p-4 text-white sm:p-6">
      <header className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 rounded-[24px] bg-[#1D1613] px-5 py-4 ring-1 ring-white/10">
        <div>
          <p className="text-[11px] font-extrabold tracking-wider text-[#F2B400] uppercase">
            Live Counter &amp; Kitchen Order Display
          </p>
          <h1 className="font-display text-2xl uppercase sm:text-4xl">{shopName} · TOKEN BOARD</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lastSync && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-white/80">
              <Clock className="h-3.5 w-3.5 text-[#F2B400]" />
              Live {lastSync.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
            </span>
          )}
          <button
            type="button"
            onClick={() => setSoundOn((s) => !s)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full px-4 text-xs font-extrabold ${
              soundOn ? 'bg-emerald-600 text-white' : 'bg-white/10 text-white/70'
            }`}
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            <span>{soundOn ? 'Chime ON' : 'Muted'}</span>
          </button>
          <button
            type="button"
            onClick={fetchBoard}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10"
            aria-label="Refresh token board"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {onBackToStore && (
            <button
              type="button"
              onClick={onBackToStore}
              className="min-h-[40px] rounded-full bg-[#F2B400] px-4 text-xs font-extrabold text-[#17120F]"
            >
              Menu
            </button>
          )}
        </div>
      </header>

      {batchActive && (
        <div className="mx-auto mt-4 flex max-w-6xl items-center justify-center gap-2 rounded-[18px] bg-[#F2B400] px-4 py-2.5 text-sm font-extrabold text-[#17120F] shadow-lg">
          <Flame className="h-5 w-5" />
          <span>{freshBatch.label}</span>
        </div>
      )}

      <main className="mx-auto mt-5 grid max-w-6xl gap-5 md:grid-cols-2">
        {/* Preparing Column */}
        <section className="rounded-[28px] bg-[#1D1613] p-5 ring-1 ring-white/10">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display flex items-center gap-2 text-2xl uppercase text-[#F2B400]">
              <ChefHat className="h-6 w-6" />
              Preparing ({preparing.length})
            </h2>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {preparing.length === 0 ? (
              <p className="col-span-full py-10 text-center text-sm text-white/50">
                No orders baking right now.
              </p>
            ) : (
              preparing.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-[20px] bg-white/8 p-4 text-center ring-1 ring-white/10"
                >
                  <p className="font-display text-3xl text-white">#{ord.shortToken}</p>
                  <p className="mt-1 truncate text-xs font-extrabold text-[#F2B400]">{ord.label}</p>
                  <p className="mt-0.5 text-[10px] font-bold text-white/60 uppercase">
                    {ord.diningPreference}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Ready Column */}
        <section className="rounded-[28px] bg-emerald-950/60 p-5 ring-2 ring-emerald-500/60">
          <div className="flex items-center justify-between border-b border-emerald-500/25 pb-3">
            <h2 className="font-display flex items-center gap-2 text-2xl uppercase text-emerald-300">
              <PackageCheck className="h-6 w-6" />
              Ready Now ({ready.length})
            </h2>
            <Bell className="h-5 w-5 text-emerald-400" />
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {ready.length === 0 ? (
              <p className="col-span-full py-10 text-center text-sm text-white/50">
                Ready orders will appear here.
              </p>
            ) : (
              ready.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-[20px] bg-emerald-600 p-4 text-center text-white shadow-xl ring-2 ring-white/30"
                >
                  <p className="font-display text-4xl">#{ord.shortToken}</p>
                  <p className="mt-1 truncate text-sm font-extrabold">{ord.label}</p>
                  <p className="mt-0.5 text-[10px] font-bold text-emerald-100 uppercase">
                    {ord.diningPreference}
                  </p>
                </div>
              ))
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
