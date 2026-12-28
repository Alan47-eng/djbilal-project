import React from 'react';
import { Play, ShoppingCart, Download, Gift, Disc3 } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';

const TrackCard = ({
  track,
  onPlay,
  onDownload,
  onBuyTrack,
  onGenreSelect,
  inCart = false,
}) => {
  const { lang } = useLanguage();
  const isFree = track.is_free === true;
  const canDownloadDirectly = isFree;
  const t = {
    playPreview: lang === 'ar' ? 'تشغيل المعاينة' : 'Play preview',
    downloadTrack: lang === 'ar' ? 'تنزيل التراك' : 'Download track',
    addToCart: lang === 'ar' ? 'أضف إلى السلة' : 'Add to cart',
    inCart: lang === 'ar' ? 'أُضيف إلى السلة' : 'In cart',
    unavailable: lang === 'ar' ? 'غير متاح بعد' : 'Not available yet',
    free: lang === 'ar' ? 'مجاني' : 'Free',
    download: lang === 'ar' ? 'تنزيل' : 'Download',
    viewGenre: lang === 'ar' ? 'عرض كل المقاطع بهذا النوع' : 'Browse all tracks in this genre',
    brand: 'DJ BILAL',
  };

  return (
    <div className="group overflow-hidden rounded-xl border border-white/[0.08] bg-[#1d1e1c] transition-colors duration-200 hover:border-violet-400/50">
      {/* Track Cover / Placeholder */}
      <div className="relative aspect-square overflow-hidden bg-[#202427]">
        {track.cover_image_url ? (
          <img
            src={resolveAssetUrl(track.cover_image_url)}
            alt={`${track.title} cover`}
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
          />
        ) : (
          <div className="flex h-full flex-col justify-between bg-[#27231f] p-5 text-[#e2a18e] sm:p-6">
            <span className="text-[10px] font-semibold tracking-[0.2em]">{t.brand}</span>
            <div className="flex flex-col gap-3">
              <Disc3 size={42} strokeWidth={1.2} aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-base font-semibold text-[#f3f0e9]">
                  <bdi dir="auto">{track.title}</bdi>
                </p>
                <p className="truncate text-sm text-slate-400">
                  <bdi dir="auto">{track.artist}</bdi>
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="absolute inset-0 flex items-center justify-center gap-4 bg-black/35 opacity-100 transition-opacity duration-150 sm:bg-black/50 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          <button
            type="button"
            onClick={() => onPlay(track)}
            aria-label={`${t.playPreview}: ${track.title}`}
            className="rounded-full bg-violet-600 p-3 text-white transition-colors duration-150 hover:bg-violet-700 focus-visible:outline-none"
            title={t.playPreview}
          >
            <Play size={20} fill="currentColor" aria-hidden="true" />
          </button>
          {canDownloadDirectly ? (
            <button
              type="button"
              onClick={() => onDownload(track)}
              aria-label={`${t.downloadTrack}: ${track.title}`}
              className="rounded-full bg-violet-600 p-3 text-white transition-colors duration-150 hover:bg-violet-700 focus-visible:outline-none"
              title={t.downloadTrack}
            >
              <Download size={20} aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onBuyTrack(track)}
              disabled={!track.whop_plan_id || inCart}
              className="rounded-full bg-violet-600 p-3 text-white transition-colors duration-150 hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none"
              title={!track.whop_plan_id ? t.unavailable : inCart ? t.inCart : t.addToCart}
              aria-label={`${!track.whop_plan_id ? t.unavailable : inCart ? t.inCart : t.addToCart}: ${track.title}`}
            >
              <ShoppingCart size={20} aria-hidden="true" />
            </button>
          )}
        </div>

        {/* FREE badge */}
        {track.is_free && (
          <div className="absolute top-3 left-3">
            <span className="inline-flex items-center gap-1 rounded-lg bg-violet-600 px-2.5 py-1 text-xs font-extrabold text-white shadow-sm">
              <Gift size={12} />
              {t.free.toUpperCase()}
            </span>
          </div>
        )}
      </div>

      {/* Track Info */}
      <div className="bg-[#1d1e1c] p-4 sm:p-5">
        <h3 className="truncate text-lg font-bold text-white transition-colors group-hover:text-violet-200">
          {track.title}
        </h3>
        <p className="text-slate-400 text-sm truncate mb-3">
          {track.artist}
        </p>
        {(track.genres?.length > 0 || track.tempo) && (
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {track.genres?.map((genre) => (
              <button
                key={genre}
                type="button"
                onClick={() => onGenreSelect?.(genre)}
                aria-label={`${t.viewGenre}: ${genre}`}
                title={t.viewGenre}
                className="rounded-full border border-white/[0.08] bg-black/20 px-2 py-1 text-[10px] font-medium text-slate-300 transition-colors hover:border-[#c8644b]/40 hover:text-[#e2a18e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
              >
                {genre}
              </button>
            ))}
            {track.tempo && (
              <span className="rounded-full border border-[#c8644b]/25 bg-[#c8644b]/10 px-2 py-1 text-[10px] font-semibold text-[#e2a18e]">
                {lang === 'ar' ? `الإيقاع ${track.tempo}` : `Tempo ${track.tempo}`}
              </span>
            )}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">
            {new Date(track.created_at).toLocaleDateString()}
          </span>
          {isFree ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-violet-500/15 px-3 py-1 text-sm font-semibold text-violet-300">
              <Gift size={16} />
              {t.free}
            </span>
          ) : (
            <span className="text-xl font-bold text-violet-200">
              ${track.price.toFixed(2)}
            </span>
          )}
        </div>

        <div className="mt-4 flex items-center gap-3">
          {canDownloadDirectly ? (
            <button
              type="button"
              onClick={() => onDownload(track)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold text-white hover:bg-violet-700"
            >
              <Download size={16} />
              {t.download}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onBuyTrack(track)}
              disabled={!track.whop_plan_id || inCart}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold text-white hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <ShoppingCart size={16} />
              {!track.whop_plan_id ? t.unavailable : inCart ? t.inCart : t.addToCart}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default TrackCard;
