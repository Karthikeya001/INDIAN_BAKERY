import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Clock, History, X } from 'lucide-react';
import { EASE_OUT } from '../utils/motion';

export default function AdminActivityDrawer({ open, activityLog = [], onClose }) {
  const prefersReduced = useReducedMotion();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
        >
          <motion.div
            initial={prefersReduced ? { opacity: 0 } : { x: '100%' }}
            animate={{ x: 0 }}
            exit={prefersReduced ? { opacity: 0 } : { x: '100%' }}
            transition={{ duration: 0.24, ease: EASE_OUT }}
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-md flex-col bg-[#F6F2EB] text-[#17120F] shadow-2xl"
          >
            <div className="flex items-center justify-between bg-[#17120F] px-5 py-4 text-white">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[#F2B400]" />
                <span className="font-display text-lg uppercase">Counter Activity Log</span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close activity log"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/14"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {activityLog.length === 0 ? (
                <div className="rounded-[20px] bg-white p-6 text-center soft-card-shadow">
                  <History className="mx-auto h-8 w-8 text-[#A05D29]" />
                  <p className="mt-2 text-sm font-extrabold">No counter activity logged yet</p>
                  <p className="mt-1 text-xs text-[#665B54]">
                    Every confirmed shop toggle, order update, price change, and offer publish is recorded here.
                  </p>
                </div>
              ) : (
                activityLog.map((entry, idx) => (
                  <div key={entry.id || idx} className="rounded-[18px] bg-white p-3.5 soft-card-shadow">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-extrabold text-[#A05D29] uppercase">
                      <span>{String(entry.action_type || '').replace(/_/g, ' ')}</span>
                      <span className="inline-flex items-center gap-1 text-[#665B54]">
                        <Clock className="h-3 w-3" />
                        {new Date(entry.created_at).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-bold text-[#17120F]">{entry.summary}</p>
                    {(entry.old_values || entry.new_values) && (
                      <div className="mt-1.5 rounded-lg bg-[#F6F2EB] p-2 text-[10px] font-mono text-[#17120F]">
                        {entry.old_values && (
                          <div className="truncate text-[#665B54]">
                            Old: {JSON.stringify(entry.old_values)}
                          </div>
                        )}
                        {entry.new_values && (
                          <div className="truncate font-bold text-emerald-800">
                            New: {JSON.stringify(entry.new_values)}
                          </div>
                        )}
                      </div>
                    )}
                    <p className="mt-1 text-[10px] text-[#665B54]">
                      <span className="mr-1.5 rounded bg-[#17120F] px-1.5 py-0.5 text-[9px] font-extrabold text-[#F2B400] uppercase">
                        {entry.actor_role || 'owner'}
                      </span>
                      {entry.actor_email}
                    </p>
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
