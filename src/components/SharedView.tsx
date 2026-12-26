import React, { useEffect, useState } from 'react';
import { BrandLogo } from './BrandLogo.tsx';
import { MarkdownRenderer } from './MarkdownRenderer.tsx';
import { formatTime } from '../types.ts';
import { containsUrdu } from '../utils/textUtils.ts';

interface SharedPayload {
  title: string;
  model: string;
  updatedAt: string;
  messages: Array<{ id: string; role: string; content: string; createdAt: string }>;
}

export const SharedView: React.FC<{ token: string; onBackToApp: () => void }> = ({
  token,
  onBackToApp,
}) => {
  const [data, setData] = useState<SharedPayload | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch(`/api/shared/${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error('This shared conversation is unavailable or expired.');
        return (await res.json()) as SharedPayload;
      })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : 'Unable to load shared chat.'));
  }, [token]);

  return (
    <div className="min-h-screen bg-[#F8F8FA] text-[#080925] dark:bg-[#080925] dark:text-white flex flex-col">
      <header className="border-b border-[#080925]/10 bg-white dark:border-white/10 dark:bg-[#0C0F2A] px-6 py-3.5 flex items-center justify-between">
        <BrandLogo variant="wordmark" size={28} />
        <button
          type="button"
          onClick={onBackToApp}
          className="min-h-[36px] rounded-lg bg-[#080925] px-4 py-2 text-xs font-semibold text-white hover:bg-[#171B45] dark:bg-white dark:text-[#080925]"
        >
          Open Paper Buddy
        </button>
      </header>

      <main className="mx-auto w-full max-w-[820px] flex-1 px-4 py-8 space-y-6">
        {error ? (
          <div className="rounded-xl border border-[#991B1B]/25 bg-[#FEF2F2] p-6 text-center text-sm text-[#991B1B] dark:border-[#FCA5A5]/30 dark:bg-[#991B1B]/20 dark:text-[#FECACA]">
            {error}
          </div>
        ) : !data ? (
          <p className="text-center text-sm text-[#282828]/70 dark:text-white/65">Loading shared conversation...</p>
        ) : (
          <>
            <div className="border-b border-[#080925]/10 pb-4 dark:border-white/10">
              <h1 className="font-display text-2xl font-bold text-[#080925] dark:text-white">{data.title}</h1>
              <p className="mt-1 text-xs text-[#282828]/65 dark:text-white/55">
                Shared read-only snapshot · {data.model}
              </p>
            </div>
            <div className="space-y-6">
              {data.messages.map((m) => {
                const isUrdu = containsUrdu(m.content);
                return m.role === 'user' ? (
                  <div key={m.id} className="flex flex-col items-end">
                    <div
                      dir={isUrdu ? 'rtl' : 'ltr'}
                      lang={isUrdu ? 'ur' : 'en'}
                      className={`max-w-[85%] rounded-xl bg-[#080925] px-4 py-3 text-sm text-white dark:bg-white dark:text-[#080925] ${
                        isUrdu ? 'font-urdu text-right' : ''
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{m.content}</p>
                    </div>
                    <span className="mt-1 text-[11px] text-[#282828]/55 dark:text-white/45 tabular-nums">
                      {formatTime(m.createdAt)}
                    </span>
                  </div>
                ) : (
                  <div key={m.id} className="flex items-start gap-3">
                    <BrandLogo variant="avatar" size={32} />
                    <div className="min-w-0 flex-1">
                      <MarkdownRenderer content={m.content} />
                      <span className="mt-1 block text-[11px] text-[#282828]/55 dark:text-white/45 tabular-nums">
                        {formatTime(m.createdAt)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </main>

      <footer className="border-t border-[#080925]/10 py-5 text-center text-xs text-[#282828]/60 dark:border-white/10 dark:text-white/50">
        Paper Buddy · Shared conversation
      </footer>
    </div>
  );
};
