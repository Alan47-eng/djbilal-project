import React from 'react';
import { Download, Play, ShoppingCart } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';

const AlbumTrackList = ({ tracks, onPlay, onDownload, onBuyTrack, inCart }) => {
  const { lang } = useLanguage();
  const t = {
    play: lang === 'ar' ? 'تشغيل المعاينة' : 'Play preview',
    download: lang === 'ar' ? 'تنزيل مجاني' : 'Free download',
    addToCart: lang === 'ar' ? 'أضف إلى السلة' : 'Add to cart',
    inCart: lang === 'ar' ? 'أُضيف إلى السلة' : 'Already in cart',
    unavailable: lang === 'ar' ? 'غير متاح بعد' : 'Not available yet',
  };

  return (
    <ol className="divide-y divide-white/[0.08] overflow-hidden rounded-xl border border-white/[0.08] bg-[#1d2023]">
      {tracks.map((track, index) => {
        const free = track.is_free === true;
        const addedToCart = inCart(track.id);
        const canPurchase = Boolean(track.whop_plan_id);

        return (
          <li
            key={track.id}
            className="flex min-w-0 items-center gap-3 px-3 py-3 transition-colors hover:bg-white/[0.03] sm:gap-4 sm:px-4"
          >
            <span className="w-5 shrink-0 text-center text-xs tabular-nums text-slate-500">
              {index + 1}
            </span>
            <img
              src={resolveAssetUrl(track.cover_image_url)}
              alt=""
              className="h-11 w-11 shrink-0 rounded-md bg-[#292d30] object-cover"
              loading="lazy"
            />
            <button
              type="button"
              onClick={() => onPlay(track)}
              aria-label={`${t.play}: ${track.title}`}
              title={t.play}
              className="shrink-0 rounded-full p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
            >
              <Play size={17} fill="currentColor" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-100">{track.title}</p>
              <p className="truncate text-xs text-slate-400">{track.artist}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="hidden text-sm font-medium text-slate-300 sm:inline">
                {free ? t.download : `$${Number(track.price).toFixed(2)}`}
              </span>
              {free ? (
                <button
                  type="button"
                  onClick={() => onDownload(track)}
                  aria-label={`${t.download}: ${track.title}`}
                  title={t.download}
                  className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white"
                >
                  <Download size={17} />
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
                  <ShoppingCart size={17} />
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
