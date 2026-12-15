import React, { useState } from 'react';
import { Download, Play, ShoppingCart } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';

const formatDuration = (seconds) => {
  const duration = Number(seconds);
  if (!Number.isFinite(duration) || duration <= 0) return '--:--';
  const minutes = Math.floor(duration / 60);
  const remainingSeconds = Math.floor(duration % 60);
  return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
};

const AlbumTrackRow = ({
  track,
  index,
  onPlay,
  onDownload,
  onBuyTrack,
  onGenreSelect,
  inCart,
  labels,
}) => {
  const [duration, setDuration] = useState(track.duration || 0);
  const free = track.is_free === true;
  const addedToCart = inCart(track.id);
  const canPurchase = Boolean(track.whop_plan_id);
  const genres = Array.isArray(track.genres) ? track.genres : [];

  return (
    <tr className="border-t border-white/[0.07] transition-colors hover:bg-white/[0.025]">
      <td className="px-3 py-3 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="w-5 shrink-0 text-center text-xs tabular-nums text-slate-500">
            {index + 1}
          </span>
          {track.cover_image_url && (
            <img
              src={resolveAssetUrl(track.cover_image_url)}
              alt=""
              className="h-10 w-10 shrink-0 rounded-md object-cover"
              loading="lazy"
            />
          )}
          <button
            type="button"
            onClick={() => onPlay(track)}
            aria-label={`${labels.play}: ${track.title}`}
            title={labels.play}
            className="shrink-0 rounded-full border border-white/10 p-2 text-slate-300 transition-colors hover:border-[#c8644b]/50 hover:bg-[#c8644b]/10 hover:text-[#e2a18e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
          >
            <Play size={14} fill="currentColor" />
          </button>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-[#f3f0e9]">{track.title}</p>
            <p className="truncate text-xs text-slate-400">{track.artist}</p>
          </div>
        </div>
      </td>
      <td className="px-3 py-3 sm:px-4">
        <div className="flex max-w-56 flex-wrap items-center gap-1.5">
          {genres.length ? genres.map((genre) => (
            <button
              key={genre}
              type="button"
              onClick={() => onGenreSelect?.(genre)}
              aria-label={`${labels.viewGenre}: ${genre}`}
              title={labels.viewGenre}
              className="rounded-md border border-[#c8644b]/25 bg-[#c8644b]/[0.08] px-2 py-1 text-[11px] font-medium text-[#e2a18e] transition-colors hover:border-[#c8644b]/60 hover:bg-[#c8644b]/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
            >
              {genre}
            </button>
          )) : <span className="text-xs text-slate-500">—</span>}
        </div>
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-300 sm:px-4">
        {track.preview_url && (
          <audio
            src={resolveAssetUrl(track.preview_url)}
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            aria-hidden="true"
            tabIndex={-1}
            className="hidden"
          />
        )}
        {formatDuration(duration)}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-xs tabular-nums text-slate-300 sm:px-4">
        {track.tempo ? `${track.tempo} ${labels.tempo}` : '—'}
      </td>
      <td className="px-3 py-3 text-end sm:px-4">
        <div className="flex items-center justify-end gap-2">
          <span className={`whitespace-nowrap text-xs font-semibold ${free ? 'text-emerald-300' : 'text-[#f3f0e9]'}`}>
            {free ? labels.free : `$${Number(track.price).toFixed(2)}`}
          </span>
          {free ? (
            <button
              type="button"
              onClick={() => onDownload(track)}
              aria-label={`${labels.download}: ${track.title}`}
              title={labels.download}
              className="rounded-md p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
            >
              <Download size={15} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onBuyTrack(track)}
              disabled={!canPurchase || addedToCart}
              aria-label={!canPurchase ? labels.unavailable : addedToCart ? labels.inCart : labels.addToCart}
              title={!canPurchase ? labels.unavailable : addedToCart ? labels.inCart : labels.addToCart}
              className="rounded-md p-2 text-slate-300 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
            >
              <ShoppingCart size={15} />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
};

const AlbumTrackList = ({ tracks, onPlay, onDownload, onBuyTrack, onGenreSelect, inCart }) => {
  const { lang } = useLanguage();
  const labels = {
    track: lang === 'ar' ? 'المقطع / الفنان' : 'Track / Artist',
    genre: lang === 'ar' ? 'النوع الموسيقي' : 'Genre',
    time: lang === 'ar' ? 'المدة' : 'Time',
    tempo: lang === 'ar' ? 'الإيقاع' : 'Tempo',
    actions: lang === 'ar' ? 'السعر' : 'Price',
    play: lang === 'ar' ? 'تشغيل المعاينة' : 'Play preview',
    download: lang === 'ar' ? 'تنزيل مجاني' : 'Free download',
    addToCart: lang === 'ar' ? 'أضف إلى السلة' : 'Add to cart',
    inCart: lang === 'ar' ? 'أُضيف إلى السلة' : 'Already in cart',
    unavailable: lang === 'ar' ? 'غير متاح بعد' : 'Not available yet',
    free: lang === 'ar' ? 'مجاني' : 'Free',
    viewGenre: lang === 'ar' ? 'عرض كل المقاطع بهذا النوع' : 'Browse all tracks in this genre',
  };

  return (
    <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#191d20]">
      <table className="w-full min-w-[690px] border-collapse text-start" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <thead className="bg-white/[0.025]">
          <tr className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            <th className="px-3 py-3 text-start sm:px-4">{labels.track}</th>
            <th className="px-3 py-3 text-start sm:px-4">{labels.genre}</th>
            <th className="px-3 py-3 text-start sm:px-4">{labels.time}</th>
            <th className="px-3 py-3 text-start sm:px-4">{labels.tempo}</th>
            <th className="px-3 py-3 text-end sm:px-4">{labels.actions}</th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((track, index) => (
            <AlbumTrackRow
              key={track.id}
              track={track}
              index={index}
              labels={labels}
              onPlay={onPlay}
              onDownload={onDownload}
              onBuyTrack={onBuyTrack}
              onGenreSelect={onGenreSelect}
              inCart={inCart}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default AlbumTrackList;
