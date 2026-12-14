import { useState } from 'react';
import { Check, Copy, Quote as QuoteIcon } from 'lucide-react';
import { Card } from '@/components/ui/misc';
import { quoteForDate } from './quotes';

export function QuoteCard({ today }: { today: string }) {
  const q = quoteForDate(today);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`“${q.text}” — ${q.author}, ${q.source}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard unavailable — ignore */
    }
  };

  return (
    <Card className="relative overflow-hidden bg-gradient-to-br from-card to-mint-light/60 p-5 sm:px-7 sm:py-6">
      <QuoteIcon aria-hidden className="pointer-events-none absolute -right-3 -top-4 size-28 rotate-180 text-emerald/[0.07]" />
      <div className="relative flex items-start gap-4">
        <span className="mt-0.5 hidden size-9 shrink-0 place-items-center rounded-lg bg-mint-light text-emerald sm:grid">
          <QuoteIcon className="size-4" aria-hidden />
        </span>
        <figure className="min-w-0 flex-1">
          <p className="eyebrow mb-2">Quote of the day</p>
          <blockquote className="font-display text-[18px] leading-snug text-ink sm:text-[21px]">“{q.text}”</blockquote>
          <figcaption className="mt-2.5 text-[13px] text-muted">
            — <span className="font-semibold text-emerald-dark dark:text-emerald">{q.author}</span>
            <span className="mx-1.5 opacity-50">·</span>
            <cite className="not-italic">{q.source}</cite>
          </figcaption>
        </figure>
        <button
          onClick={() => void copy()}
          className="shrink-0 rounded-md p-1.5 text-muted transition-colors hover:bg-mint-light hover:text-ink"
          aria-label={copied ? 'Copied' : 'Copy quote'}
          title={copied ? 'Copied' : 'Copy quote'}
        >
          {copied ? <Check className="size-4 text-emerald" /> : <Copy className="size-4" />}
        </button>
      </div>
    </Card>
  );
}
