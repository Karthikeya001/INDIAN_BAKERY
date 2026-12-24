import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, MessageSquareWarning } from 'lucide-react';

export default function AdminFeedbackTab({ feedback = [], savingKey, onRunAction }) {
  const [filter, setFilter] = useState('all'); // 'all' | 'unread' | 'open' | 'resolved'

  const filtered = useMemo(() => {
    return feedback.filter((fb) => {
      if (filter === 'unread') return !fb.is_read;
      if (filter === 'open') return !fb.resolved;
      if (filter === 'resolved') return Boolean(fb.resolved);
      return true;
    });
  }, [feedback, filter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'all', label: `All Notes (${feedback.length})` },
          { id: 'unread', label: `Unread (${feedback.filter((f) => !f.is_read).length})` },
          { id: 'open', label: `Needs Action (${feedback.filter((f) => !f.resolved).length})` },
          { id: 'resolved', label: 'Resolved' },
        ].map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`min-h-[38px] rounded-full px-4 text-xs font-extrabold ${
              filter === f.id
                ? 'bg-[#17120F] text-[#F2B400]'
                : 'bg-white text-[#17120F] soft-card-shadow'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[24px] bg-white p-8 text-center soft-card-shadow">
          <MessageSquareWarning className="mx-auto h-9 w-9 text-[#A05D29]" />
          <p className="mt-2 text-sm font-extrabold text-[#17120F]">
            No customer feedback in this filter
          </p>
          <p className="mt-1 text-xs text-[#665B54]">
            Private notes sent via &ldquo;Tell the Owner Privately&rdquo; appear only here for your eyes.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((fb) => (
            <div
              key={fb.id}
              className={`rounded-[22px] bg-white p-4 soft-card-shadow ${
                !fb.is_read ? 'ring-2 ring-[#F2B400]' : 'ring-1 ring-black/5'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!fb.is_read && (
                      <span className="rounded-full bg-[#F2B400] px-2 py-0.5 text-[10px] font-extrabold text-[#17120F] uppercase">
                        Unread
                      </span>
                    )}
                    <span className="rounded-full bg-[#F6F2EB] px-2.5 py-0.5 text-[11px] font-bold">
                      {fb.rating} ★ · {fb.category}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-extrabold text-[#17120F]">
                    {fb.customer_name}
                    {fb.customer_email ? (
                      <span className="ml-1.5 text-xs font-normal text-[#665B54]">
                        ({fb.customer_email})
                      </span>
                    ) : null}
                  </p>
                </div>

                <div className="flex gap-1.5">
                  {!fb.is_read && (
                    <button
                      type="button"
                      disabled={savingKey === fb.id}
                      onClick={() =>
                        onRunAction(
                          { action: 'resolve_feedback', feedbackId: fb.id, isRead: true },
                          'Marked feedback read',
                          null,
                          fb.id
                        )
                      }
                      className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-[#F6F2EB] px-3 text-xs font-bold text-[#17120F]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Read</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={savingKey === fb.id}
                    onClick={() =>
                      onRunAction(
                        {
                          action: 'resolve_feedback',
                          feedbackId: fb.id,
                          isRead: true,
                          resolved: !fb.resolved,
                        },
                        fb.resolved ? 'Reopened feedback' : 'Marked resolved',
                        {
                          label: 'Undo',
                          payload: {
                            action: 'resolve_feedback',
                            feedbackId: fb.id,
                            resolved: fb.resolved,
                          },
                        },
                        fb.id
                      )
                    }
                    className={`inline-flex min-h-[36px] items-center gap-1 rounded-full px-3.5 text-xs font-extrabold ${
                      fb.resolved ? 'bg-emerald-600 text-white' : 'bg-[#17120F] text-[#F2B400]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>{fb.resolved ? 'Resolved' : 'Resolve'}</span>
                  </button>
                </div>
              </div>

              <p className="mt-3 rounded-[14px] bg-[#F6F2EB] p-3 text-xs leading-relaxed text-[#17120F]">
                {fb.message}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
