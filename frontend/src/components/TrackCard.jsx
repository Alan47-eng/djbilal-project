import React from 'react';
import { Play, ShoppingCart, Download, Gift } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';

function hashString(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash << 5) - hash + value.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function escapeSvgText(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function buildCoverArt(track) {
  const seed = hashString(`${track.title}:${track.artist}`);
  const colors = [
    ['#9f4935', '#263e45'],
    ['#733d38', '#304d50'],
    ['#b65c3f', '#3b3546'],
    ['#77483d', '#2c5360'],
  ];
  const [start, end] = colors[seed % colors.length];
  const title = track.title || 'Track';
  const artist = track.artist || '';
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 800">
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${start}" />
          <stop offset="100%" stop-color="${end}" />
        </linearGradient>
      </defs>
      <rect width="800" height="800" fill="url(#g)" />
      <circle cx="640" cy="160" r="120" fill="rgba(255,255,255,0.14)" />
      <circle cx="140" cy="620" r="180" fill="rgba(255,255,255,0.1)" />
      <text x="60" y="585" fill="white" font-family="Arial, Helvetica, sans-serif" font-size="54" font-weight="700">${escapeSvgText(title)}</text>
      <text x="60" y="640" fill="rgba(255,255,255,0.8)" font-family="Arial, Helvetica, sans-serif" font-size="30">${escapeSvgText(artist)}</text>
      <text x="60" y="120" fill="rgba(255,255,255,0.7)" font-family="Arial, Helvetica, sans-serif" font-size="28" letter-spacing="3">DJ BILAL</text>
    </svg>
  `;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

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
  };

  return (
    <div className="group cursor-pointer overflow-hidden rounded-2xl border border-white/[0.08] bg-gradient-to-br from-[#252a2d] via-[#202427] to-[#191d20] shadow-[0_10px_24px_rgba(3,5,7,0.24),inset_0_1px_rgba(255,255,255,0.03)] transition-colors duration-200 hover:border-violet-400/40">
      {/* Track Cover / Placeholder */}
      <div className="relative aspect-square overflow-hidden bg-[#202427]">
        <img
          src={resolveAssetUrl(track.cover_image_url) || buildCoverArt(track)}
          alt={`${track.title} cover`}
          className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
          loading="lazy"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#101416]/75 via-transparent to-white/[0.04]" />

        {/* Overlay on hover */}
        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-300 flex items-center justify-center gap-4">
          <button
            onClick={() => onPlay(track)}
            className="rounded-full bg-violet-600 p-4 text-white transition-colors duration-200 hover:bg-violet-700"
            title={t.playPreview}
          >
            <Play size={24} fill="currentColor" />
          </button>
          {canDownloadDirectly ? (
            <button
              type="button"
              onClick={() => onDownload(track)}
              className="rounded-full bg-violet-600 p-4 text-white transition-colors duration-200 hover:bg-violet-700"
              title={t.downloadTrack}
            >
              <Download size={24} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onBuyTrack(track)}
              disabled={!track.whop_plan_id || inCart}
              className="rounded-full bg-violet-600 p-4 text-white transition-colors duration-200 hover:bg-violet-700 disabled:cursor-not-allowed disabled:opacity-50"
              title={!track.whop_plan_id ? t.unavailable : inCart ? t.inCart : t.addToCart}
              aria-label={t.addToCart}
            >
              <ShoppingCart size={24} />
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
      <div className="bg-gradient-to-b from-transparent to-black/[0.08] p-4 sm:p-5">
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
