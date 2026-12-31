import React from 'react';
import { Disc3, Download, Play, ShoppingCart } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';

const formatDuration = (seconds) => {
  const duration = Number(seconds);
  if (!Number.isFinite(duration) || duration <= 0) return '—';
  return `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, '0')}`;
};

const AlbumTrackList = ({
  tracks,
  onPlay,
  onDownload,
  onBuyTrack,
  onGenreSelect,
  inCart,
}) => {
  const { lang } = useLanguage();
  const t = {
    track: lang === 'ar' ? 'المقطع / الفنان' : 'Track / Artist',
    genre: lang === 'ar' ? 'النوع الموسيقي' : 'Genre',
    time: lang === 'ar' ? 'المدة' : 'Time',
    tempo: lang === 'ar' ? 'الإيقاع' : 'Tempo',
    price: lang === 'ar' ? 'السعر' : 'Price',
    play: lang === 'ar' ? 'تشغيل المعاينة' : 'Play preview',
    download: lang === 'ar' ? 'تنزيل مجاني' : 'Free download',
    addToCart: lang === 'ar' ? 'أضف إلى السلة' : 'Add to cart',
    inCart: lang === 'ar' ? 'أُضيف إلى السلة' : 'Already in cart',
    unavailable: lang === 'ar' ? 'غير متاح بعد' : 'Not available yet',
    free: lang === 'ar' ? 'مجاني' : 'Free',
    viewGenre: lang === 'ar' ? 'عرض كل المقاطع بهذا النوع' : 'Browse all tracks in this genre',
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.09] bg-[#191d20] shadow-[0_16px_40px_rgba(0,0,0,0.2)]">
      <div className="hidden md:block">
        <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] table-fixed border-collapse text-start" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
          <colgroup>
            <col className="w-[36%]" />
            <col className="w-[30%]" />
            <col className="w-[10%]" />
            <col className="w-[12%]" />
            <col className="w-[12%]" />
          </colgroup>
          <thead>
            <tr className="border-b border-white/[0.09] bg-[#202427] text-[10px] font-semibold uppercase tracking-[0.13em] text-slate-400">
              <th className="px-4 py-3.5 text-start">{t.track}</th>
              <th className="px-4 py-3.5 text-start">{t.genre}</th>
              <th className="px-3 py-3.5 text-center">{t.time}</th>
              <th className="px-3 py-3.5 text-center">{t.tempo}</th>
              <th className="px-4 py-3.5 text-end">{t.price}</th>
            </tr>
          </thead>
          <tbody>
            {tracks.map((track, index) => {
              const free = track.is_free === true;
              const addedToCart = inCart(track.id);
              const canPurchase = Boolean(track.whop_plan_id);
              const genres = Array.isArray(track.genres) ? track.genres : [];
              const visibleGenres = genres.slice(0, 2);

              return (
                <tr
                  key={track.id}
                  className="h-[68px] border-b border-white/[0.065] transition-colors last:border-b-0 odd:bg-black/[0.035] hover:bg-[#292d2f]"
                >
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="w-5 shrink-0 text-center text-xs tabular-nums text-slate-500">
                        {String(index + 1).padStart(2, '0')}
                      </span>
                      {track.cover_image_url ? (
                        <img
                          src={resolveAssetUrl(track.cover_image_url)}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded-lg object-cover ring-1 ring-white/10"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#24282a] text-[#c87962]">
                          <Disc3 size={19} strokeWidth={1.6} />
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => onPlay(track)}
                        aria-label={`${t.play}: ${track.title}`}
                        title={t.play}
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/[0.12] text-slate-300 transition-all hover:border-[#c8644b]/70 hover:bg-[#c8644b]/15 hover:text-[#efb5a3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
                      >
                        <Play size={13} fill="currentColor" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-semibold leading-5 text-[#f3f0e9]">
                          <bdi dir="auto">{track.title}</bdi>
                        </p>
                        <p className="truncate text-xs leading-4 text-slate-400">
                          <bdi dir="auto">{track.artist}</bdi>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap">
                      {visibleGenres.length ? visibleGenres.map((genre) => (
                        <button
                          key={genre}
                          type="button"
                          onClick={() => onGenreSelect?.(genre)}
                          aria-label={`${t.viewGenre}: ${genre}`}
                          title={`${t.viewGenre}: ${genre}`}
                          className="max-w-[46%] truncate rounded-md border border-[#a95640]/35 bg-[#a95640]/[0.11] px-2.5 py-1.5 text-[11px] font-medium leading-4 text-[#e2a18e] transition-colors hover:border-[#c8644b]/70 hover:bg-[#c8644b]/20 hover:text-[#f1c0b1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
                        >
                          {genre}
                        </button>
                      )) : <span className="text-xs text-slate-500">—</span>}
                      {genres.length > visibleGenres.length && (
                        <span className="shrink-0 rounded-md border border-white/[0.08] bg-white/[0.04] px-2 py-1.5 text-[10px] font-medium text-slate-400">
                          +{genres.length - visibleGenres.length}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-center text-xs tabular-nums text-slate-300">
                    {formatDuration(track.duration)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-center text-xs tabular-nums text-slate-300">
                    {track.tempo ? `${track.tempo} ${t.tempo}` : '—'}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <span className={`whitespace-nowrap text-xs font-bold tabular-nums ${free ? 'text-emerald-300' : 'text-[#f3f0e9]'}`}>
                        {free ? t.free : `$${Number(track.price).toFixed(2)}`}
                      </span>
                      {free ? (
                        <button
                          type="button"
                          onClick={() => onDownload(track)}
                          aria-label={`${t.download}: ${track.title}`}
                          title={t.download}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/[0.08] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
                        >
                          <Download size={15} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onBuyTrack(track)}
                          disabled={!canPurchase || addedToCart}
                          aria-label={!canPurchase ? t.unavailable : addedToCart ? t.inCart : t.addToCart}
                          title={!canPurchase ? t.unavailable : addedToCart ? t.inCart : t.addToCart}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-[#c8644b]/15 hover:text-[#efb5a3] disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
                        >
                          <ShoppingCart size={15} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      <div className="divide-y divide-white/[0.07] md:hidden">
        {tracks.map((track) => {
          const free = track.is_free === true;
          const canPurchase = Boolean(track.whop_plan_id);
          const addedToCart = inCart(track.id);
          const genres = Array.isArray(track.genres) ? track.genres : [];

          return (
            <article key={track.id} className="flex items-center gap-3 p-3.5">
              {track.cover_image_url ? (
                <img
                  src={resolveAssetUrl(track.cover_image_url)}
                  alt=""
                  className="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-white/10"
                  loading="lazy"
                />
              ) : (
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-white/[0.08] bg-[#24282a] text-[#c87962]">
                  <Disc3 size={22} strokeWidth={1.6} />
                </span>
              )}

              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onPlay(track)}
                  className="block max-w-full text-start focus-visible:outline-none"
                  aria-label={`${t.play}: ${track.title}`}
                >
                  <p className="truncate text-sm font-semibold text-[#f3f0e9]">
                    <bdi dir="auto">{track.title}</bdi>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-slate-400">
                    <bdi dir="auto">{track.artist}</bdi>
                  </p>
                </button>
                {genres.length > 0 && (
                  <p className="mt-1 truncate text-[11px] text-[#d2927f]">{genres.slice(0, 2).join(' · ')}</p>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className={`text-xs font-bold ${free ? 'text-emerald-300' : 'text-[#f3f0e9]'}`}>
                  {free ? t.free : `$${Number(track.price).toFixed(2)}`}
                </span>
                {free ? (
                  <button
                    type="button"
                    onClick={() => onDownload(track)}
                    aria-label={`${t.download}: ${track.title}`}
                    title={t.download}
                    className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-600 text-white transition-colors hover:bg-violet-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
                  >
                    <Download size={18} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onBuyTrack(track)}
                    disabled={!canPurchase || addedToCart}
                    aria-label={!canPurchase ? t.unavailable : addedToCart ? t.inCart : t.addToCart}
                    title={!canPurchase ? t.unavailable : addedToCart ? t.inCart : t.addToCart}
                    className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#c8644b] text-white disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#efb5a3]"
                  >
                    <ShoppingCart size={18} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default AlbumTrackList;
