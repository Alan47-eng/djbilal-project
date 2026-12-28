import React, { useState } from 'react';
import { Download, Play, Gift, Disc3 } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { getApiErrorMessage } from '../utils/errors';
import { downloadTrackFile } from '../utils/downloads';

const FreeTracksList = ({ tracks, onPlay }) => {
  const { lang } = useLanguage();
  const freeTracks = tracks.filter((t) => t.is_free);
  const [activeCategory, setActiveCategory] = useState('all');
  const [downloading, setDownloading] = useState(null);
  const [error, setError] = useState(null);
  const t = {
    noFreeTracks: lang === 'ar' ? 'لا توجد تراكات مجانية بعد.' : 'No free tracks have been added yet.',
    intro: lang === 'ar' ? 'نزّل الملفات المجانية بالأسفل بضغطة واحدة وبدون تسجيل.' : 'Download the files below for free — one click, no signup required.',
    all: lang === 'ar' ? 'الكل' : 'All',
    simplePack: lang === 'ar' ? 'حزمة بسيطة' : 'Simple Pack',
    noCategory: lang === 'ar' ? 'لا توجد ملفات مجانية في هذا التصنيف بعد.' : 'No free files in this category yet.',
    preview: lang === 'ar' ? 'معاينة' : 'Preview',
    downloading: lang === 'ar' ? 'جاري التنزيل...' : 'Downloading...',
    download: lang === 'ar' ? 'تنزيل' : 'Download',
    downloadFailed: lang === 'ar' ? 'فشل التنزيل.' : 'Download failed.',
    free: lang === 'ar' ? 'مجاني' : 'FREE',
    vst: 'VST',
  };

  const belongsToCategory = (track, category) => {
    if (category === 'all') return true;
    const normalizedCategory = (track.category || '').toLowerCase();
    if (normalizedCategory) {
      if (category === 'simple-pack') return normalizedCategory === 'simple-pack';
      if (category === 'vst') return normalizedCategory === 'vst';
    }
    const text = `${track.title} ${track.artist}`.toLowerCase();

    if (category === 'simple-pack') {
      return (
        text.includes('simple pack') ||
        text.includes('simple back') ||
        text.includes('backing') ||
        text.includes('back track') ||
        text.includes('backtrack')
      );
    }
    if (category === 'vst') return text.includes('vst');
    return true;
  };

  const filteredTracks = freeTracks.filter((track) => belongsToCategory(track, activeCategory));

  const buildDownloadName = (track, sourceUrl) => {
    const fallbackExt = 'mp3';
    let extension = fallbackExt;
    try {
      const parsed = new URL(sourceUrl, window.location.origin);
      const match = parsed.pathname.match(/\.([a-zA-Z0-9]+)$/);
      if (match?.[1]) {
        extension = match[1].toLowerCase();
      }
    } catch {
      extension = fallbackExt;
    }
    return `${track.title} - ${track.artist}.${extension}`;
  };

  const handleFreeDownload = async (track) => {
    try {
      setDownloading(track.id);
      setError(null);
      const sourceRef = track.full_file_path || track.preview_url || '';
      await downloadTrackFile({
        id: track.id,
        isFree: true,
        title: track.title,
        artist: track.artist,
      });
    } catch (err) {
      setError(getApiErrorMessage(err, t.downloadFailed));
    } finally {
      setDownloading(null);
    }
  };

  if (freeTracks.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-700 bg-slate-900 p-10 text-center text-slate-500">
        <Gift size={36} className="mx-auto mb-3 opacity-40" />
        <p>{t.noFreeTracks}</p>
      </div>
    );
  }

  return (
    <div>
      <p className="mb-4 text-sm text-slate-400">
        {t.intro}
      </p>

      <div className="mb-5 flex flex-wrap gap-2">
        {[
          { id: 'all', label: t.all },
          { id: 'simple-pack', label: t.simplePack },
          { id: 'vst', label: t.vst },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveCategory(item.id)}
            aria-pressed={activeCategory === item.id}
            className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
              activeCategory === item.id
                ? 'bg-violet-600 text-white'
                : 'bg-[#292d31] text-slate-300 hover:bg-[#363b40]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="mb-4 rounded-lg bg-red-600/20 border border-red-500 text-red-300 px-4 py-2 text-sm">
          {error}
        </div>
      )}

      {filteredTracks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#41464b] bg-[#202327] p-8 text-center text-slate-400">
          {t.noCategory}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredTracks.map((track) => (
          <div
            key={track.id}
            className="flex items-center gap-4 rounded-2xl border border-[#383c40] bg-[#222529] p-4 transition-all duration-200 hover:border-violet-500/70"
          >
            {/* Cover */}
            <div className="relative h-16 w-16 flex-shrink-0 overflow-hidden rounded-xl bg-[#2b2e32]">
              {track.cover_image_url ? (
                <img
                  src={resolveAssetUrl(track.cover_image_url)}
                  alt={track.title}
                  className="w-full h-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center">
                  <Disc3 size={24} className="text-violet-300" aria-hidden="true" />
                </div>
              )}
              {/* FREE badge */}
              <span className={`absolute ${lang === 'ar' ? 'right-1' : 'left-1'} top-1 rounded-md bg-violet-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white shadow`}>
                {t.free}
              </span>
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-white truncate">
                <bdi dir="auto">{track.title}</bdi>
              </p>
              <p className="text-sm text-slate-400 truncate">
                <bdi dir="auto">{track.artist}</bdi>
              </p>
              {(track.genres?.length > 0 || track.tempo) && (
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  {track.genres?.map((genre) => (
                    <span key={genre} className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[10px] text-slate-400">
                      {genre}
                    </span>
                  ))}
                  {track.tempo && (
                    <span className="text-[10px] font-semibold text-[#e2a18e]">
                      {lang === 'ar' ? `الإيقاع ${track.tempo}` : `Tempo ${track.tempo}`}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => onPlay(track)}
                aria-label={`${t.preview}: ${track.title}`}
                className="rounded-lg border border-[#41464b] bg-[#292d31] p-2 text-slate-300 transition-colors hover:bg-[#363b40] hover:text-white"
                title={t.preview}
              >
                <Play size={16} fill="currentColor" />
              </button>
              <button
                type="button"
                onClick={() => handleFreeDownload(track)}
                disabled={downloading === track.id}
                className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-violet-700 disabled:opacity-60"
              >
                <Download size={15} />
                {downloading === track.id ? t.downloading : t.download}
              </button>
            </div>
          </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default FreeTracksList;
