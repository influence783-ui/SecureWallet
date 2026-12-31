import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Newspaper, RefreshCw } from "lucide-react";
import { api } from "./api";
import { TokenIcon } from "./ui";

/**
 * Latest crypto news banner slider for the wallet dashboard.
 * Real headlines from Cointelegraph + Decrypt RSS via the server action
 * (cached 10 min, fetch time shown). Smooth auto-slide with swipe,
 * arrows and dots; pauses on hover/touch/focus and for reduced motion.
 * Each banner opens the real article. No invented headlines, ever.
 */

const COIN_HINTS: [RegExp, string][] = [
  [/\bbitcoin\b|\bbtc\b/i, "bitcoin:BTC"],
  [/\bethereum\b|\beth\b/i, "ethereum:ETH"],
  [/\bsolana\b|\bsol\b/i, "solana:SOL"],
  [/\bxrp\b|\bripple\b/i, "xrp:XRP"],
  [/\bdogecoin\b|\bdoge\b/i, "dogecoin:DOGE"],
  [/\bcardano\b|\bada\b/i, "cardano:ADA"],
  [/\btether\b|\busdt\b|stablecoin/i, "ethereum:USDT"],
  [/\bbnb\b|\bbinance\b/i, "bsc:BNB"],
  [/\btron\b|\btrx\b/i, "tron:TRX"],
  [/\blitecoin\b|\bltc\b/i, "litecoin:LTC"],
];

const BANNERS = [
  "linear-gradient(120deg,#0b1b3a 0%,#123064 55%,#0d4d5c 100%)",
  "linear-gradient(120deg,#1a1033 0%,#3b1d6e 55%,#123064 100%)",
  "linear-gradient(120deg,#06281e 0%,#0a5c40 55%,#0d3b4c 100%)",
  "linear-gradient(120deg,#2b1206 0%,#6e3410 55%,#3b1d6e 100%)",
  "linear-gradient(120deg,#0b2436 0%,#0e4d6e 55%,#123064 100%)",
];

function timeAgo(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export function CryptoNewsSlider() {
  const qc = useQueryClient();
  const news = useQuery({
    queryKey: ["crypto-news"],
    queryFn: () => api.getCryptoNews({ force: false }),
    staleTime: 5 * 60_000,
    refetchInterval: 10 * 60_000,
    retry: 1,
  });
  const refresh = useMutation({
    mutationFn: () => api.getCryptoNews({ force: true }),
    onSuccess: (data) => qc.setQueryData(["crypto-news"], data),
    onError: () => undefined,
  });

  const items = news.data?.items ?? [];
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchX = useRef<number | null>(null);
  const count = items.length;

  const goTo = useCallback((i: number) => {
    if (count === 0) return;
    setIndex(((i % count) + count) % count);
  }, [count]);

  // Keep the index valid when fresh headlines replace the list.
  useEffect(() => { if (index >= count) setIndex(0); }, [count, index]);

  useEffect(() => {
    if (paused || count < 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setIndex((i) => (i + 1) % count), 5000);
    return () => window.clearInterval(t);
  }, [paused, count, index]);

  return (
    <section aria-label="Latest crypto news" className="min-w-0">
      <div className="mb-1.5 flex items-center gap-2 px-0.5">
        <Newspaper size={15} style={{ color: "var(--accent)" }} aria-hidden />
        <h2 className="text-sm font-extrabold">Latest Crypto News</h2>
        <span className="live-dot" aria-hidden />
        {news.data?.fetchedAt && (
          <span className="truncate text-xs" style={{ color: "var(--dim)" }}>
            updated {new Date(news.data.fetchedAt).toLocaleTimeString("en-PK", { hour: "numeric", minute: "2-digit" })}
          </span>
        )}
        <button type="button" aria-label="Refresh crypto news"
          className="btn-ghost ml-auto !min-h-8 !px-2"
          disabled={refresh.isPending}
          onClick={() => refresh.mutate()}>
          <RefreshCw size={15} className={refresh.isPending ? "animate-spin" : undefined} />
        </button>
      </div>

      {news.isPending ? (
        <div className="flex h-[56px] items-center justify-center rounded-[var(--radius)] sm:h-[60px]"
          style={{ background: "var(--surface2)", border: "1px solid var(--border)" }}
          aria-label="Loading latest crypto news">
          <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--dim)" }}>
            <RefreshCw size={16} className="animate-spin" aria-hidden />
            Loading latest crypto news…
          </p>
        </div>
      ) : count === 0 ? (
        <div className="flex min-h-[56px] flex-col items-center justify-center gap-2 rounded-[var(--radius)] px-4 py-3 text-center"
          style={{ background: "var(--surface2)", border: "1px solid var(--border)" }}>
          <p className="text-sm font-semibold" style={{ color: "var(--dim)" }}>
            {news.data?.error ?? "Latest crypto news is unavailable right now."}
          </p>
          <button type="button" className="btn-ghost !min-h-9 text-sm"
            disabled={refresh.isPending} onClick={() => refresh.mutate()}>
            {refresh.isPending ? "Trying again…" : "Try again"}
          </button>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-[var(--radius)] shadow-md"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          onTouchStart={(e) => { setPaused(true); touchX.current = e.touches[0]?.clientX ?? null; }}
          onTouchEnd={(e) => {
            const start = touchX.current;
            const end = e.changedTouches[0]?.clientX;
            touchX.current = null;
            window.setTimeout(() => setPaused(false), 4000);
            if (start == null || end == null) return;
            if (start - end > 42) goTo(index + 1);
            else if (end - start > 42) goTo(index - 1);
          }}>
          <div className="flex transition-transform duration-[650ms] ease-[cubic-bezier(.32,.72,.24,1)]"
            style={{ transform: `translateX(-${index * 100}%)` }}>
            {items.map((item, i) => {
              const coin = COIN_HINTS.find(([re]) => re.test(item.title))?.[1];
              return (
                <a key={item.link} href={item.link} target="_blank" rel="noopener noreferrer"
                  aria-label={`${item.title} — ${item.source}, opens article`}
                  aria-hidden={i !== index} tabIndex={i === index ? 0 : -1}
                  className="relative block h-[56px] w-full shrink-0 overflow-hidden text-white sm:h-[60px]"
                  style={{ background: BANNERS[i % BANNERS.length] }}>
                  {/* soft decorative rings, pure CSS */}
                  <span aria-hidden className="absolute -right-10 -top-16 h-44 w-44 rounded-full border-[22px] border-white/10" />
                  <span aria-hidden className="absolute -bottom-20 right-24 h-36 w-36 rounded-full bg-white/5" />
                  <span className="relative flex h-full items-center gap-2.5 px-3.5 py-1.5 pr-14 sm:gap-3 sm:px-12">
                    <span className="hidden shrink-0 min-[420px]:block">
                      {coin
                        ? <TokenIcon tokenKey={coin} size={36} />
                        : (
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white/15 backdrop-blur">
                            <Newspaper size={18} aria-hidden />
                          </span>
                        )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300">
                        {item.source}
                        <span className="font-semibold normal-case tracking-normal text-white/70">
                          {timeAgo(item.publishedAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 truncate text-sm font-extrabold leading-tight sm:text-[15px]">
                        {item.title}
                      </span>
                    </span>
                  </span>
                </a>
              );
            })}
          </div>

          {count > 1 && (
            <>
              <button type="button" aria-label="Previous news"
                className="absolute left-2 top-1/2 hidden h-7 w-7 sm:flex -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition hover:bg-black/55"
                onClick={() => goTo(index - 1)}>
                <ChevronLeft size={16} />
              </button>
              <button type="button" aria-label="Next news"
                className="absolute right-2 top-1/2 hidden h-7 w-7 sm:flex -translate-y-1/2 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur transition hover:bg-black/55"
                onClick={() => goTo(index + 1)}>
                <ChevronRight size={16} />
              </button>
              <div className="absolute bottom-1.5 right-3 flex items-center gap-1"
                role="tablist" aria-label="News slides">
                {items.map((item, i) => (
                  <button key={item.link} type="button" role="tab"
                    aria-selected={i === index}
                    aria-label={`News ${i + 1} of ${count}: ${item.title}`}
                    className="rounded-full transition-all duration-300"
                    style={{
                      width: i === index ? 14 : 5, height: 5, minHeight: 5,
                      background: i === index ? "#fff" : "rgba(255,255,255,.45)",
                    }}
                    onClick={() => goTo(i)} />
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {news.data?.error && count > 0 && (
        <p className="mt-1.5 px-0.5 text-xs" style={{ color: "var(--warning)" }}>
          {news.data.error}
        </p>
      )}
      <p className="mt-1.5 px-0.5 text-xs" style={{ color: "var(--dim)" }}>
        Headlines from Cointelegraph &amp; Decrypt — tap a banner to read the full story.
      </p>
    </section>
  );
}
