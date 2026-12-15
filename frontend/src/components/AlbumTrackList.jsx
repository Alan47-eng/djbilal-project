import React from 'react';
import { Download, Play, ShoppingCart } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

const AlbumTrackList = ({ tracks, onPlay, onDownload, onBuyTrack, inCart }) => {
  const { lang } = useLanguage();
  const t = {
    play: lang === 'ar' ? 'تشغيل المعاينة' : 'Play preview',
    download: lang === 'ar' ? 'تنزيل مجاني' : 'Free download',
    addToCart: lang === 'ar' ? 'أضف إلى السلة' : 'Add to cart',
    inCart: lang === 'ar' ? 'أُضيف إلى السلة' : 'Already in cart',
    unavailable: lang === 'ar' ? 'غير متاح بعد' : 'Not available yet',
    tempo: lang === 'ar' ? 'الإيقاع' : 'Tempo',
    free: lang === 'ar' ? 'مجاني' : 'Free',
  };

  return (
    <ol className="divide-y divide-white/[0.08]">
      {tracks.map((track, index) => {
        const free = track.is_free === true;
        const addedToCart = inCart(track.id);
        const canPurchase = Boolean(track.whop_plan_id);
        const genres = Array.isArray(track.genres) ? track.genres : [];

        return (
          <li
            key={track.id}
            className="flex min-w-0 items-center gap-3 py-3.5 transition-colors hover:bg-white/[0.025] sm:gap-4"
          >
            <span className="w-6 shrink-0 text-center text-xs tabular-nums text-slate-500">
              {index + 1}
            </span>
            <button
              type="button"
              onClick={() => onPlay(track)}
              aria-label={`${t.play}: ${track.title}`}
              title={t.play}
              className="shrink-0 rounded-full border border-white/10 p-2.5 text-slate-300 transition-colors hover:border-[#c8644b]/50 hover:bg-[#c8644b]/10 hover:text-white"
            >
              <Play size={16} fill="currentColor" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-100">{track.title}</p>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                <span className="truncate">{track.artist}</span>
                {genres.map((genre) => (
                  <span key={genre} className="hidden text-slate-500 sm:inline">
                    {genre}
                  </span>
                ))}
                {track.tempo && (
                  <span className="whitespace-nowrap text-[#d9a18f]">
                    {t.tempo} {track.tempo}
                  </span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-3">
              <span className={`whitespace-nowrap text-xs font-semibold sm:text-sm ${free ? 'text-emerald-300' : 'text-slate-200'}`}>
                {free ? t.free : `$${Number(track.price).toFixed(2)}`}
              </span>
              {free ? (
                <button
                  type="button"
                  onClick={() => onDownload(track)}
                  aria-label={`${t.download}: ${track.title}`}
                  title={t.download}
                  className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Download size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onBuyTrack(track)}
                  disabled={!canPurchase || addedToCart}
                  aria-label={!canPurchase ? t.unavailable : addedToCart ? t.inCart : t.addToCart}
                  title={!canPurchase ? t.unavailable : addedToCart ? t.inCart : t.addToCart}
                  className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <ShoppingCart size={16} />
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
};

export default AlbumTrackList;
