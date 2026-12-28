import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, Volume2, VolumeX, X } from 'lucide-react';
import { resolveAssetUrl } from '../api';
import { useLanguage } from '../context/LanguageContext';

const AudioPlayer = ({ track, isPlaying, onPlayPause, onClose }) => {
  const { lang } = useLanguage();
  const audioRef = useRef(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [volume, setVolume] = useState(0.7);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackError, setPlaybackError] = useState(null);
  const t = {
    playbackError: lang === 'ar' ? 'تعذر تشغيل المعاينة. حاول مرة أخرى.' : 'Preview could not be played. Please try again.',
    loadError: lang === 'ar' ? 'تعذر تحميل ملف المعاينة.' : 'Preview file could not be loaded.',
    selectTrack: lang === 'ar' ? 'اختر تراكًا للمعاينة' : 'Select a track to preview',
    seek: lang === 'ar' ? 'تقديم أو إرجاع المعاينة' : 'Seek preview',
    play: lang === 'ar' ? 'تشغيل' : 'Play',
    pause: lang === 'ar' ? 'إيقاف مؤقت' : 'Pause',
    mute: lang === 'ar' ? 'كتم الصوت' : 'Mute',
    unmute: lang === 'ar' ? 'إلغاء كتم الصوت' : 'Unmute',
    close: lang === 'ar' ? 'إغلاق المشغل' : 'Close player',
  };

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return undefined;

    const updateDuration = () => {
      setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    };
    const updateTime = () => setCurrentTime(audio.currentTime);

    audio.addEventListener('loadedmetadata', updateDuration);
    audio.addEventListener('durationchange', updateDuration);
    audio.addEventListener('timeupdate', updateTime);

    return () => {
      audio.removeEventListener('loadedmetadata', updateDuration);
      audio.removeEventListener('durationchange', updateDuration);
      audio.removeEventListener('timeupdate', updateTime);
    };
  }, []);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError(null);
  }, [track?.id, track?.preview_url]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !track) return;

    if (isPlaying) {
      audio.play().catch(() => {
        setPlaybackError(t.playbackError);
        onPlayPause(false);
      });
    } else {
      audio.pause();
    }
  }, [isPlaying, track?.id, track?.preview_url]);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.volume = isMuted ? 0 : volume;
    }
  }, [volume, isMuted]);

  const formatTime = (seconds) => {
    if (!seconds || Number.isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  if (!track) {
    return (
      <div className="fixed bottom-0 left-0 right-0 bg-slate-800 border-t border-slate-700 p-4 text-center text-slate-400">
        {t.selectTrack}
      </div>
    );
  }

  const progress = duration ? (currentTime / duration) * 100 : 0;

  return (
    <div
      className="fixed bottom-0 left-0 right-0 z-50 border-t border-white/[0.08] bg-[#222321] shadow-xl shadow-black/30"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <input
        type="range"
        min="0"
        max={duration || 0}
        step="0.1"
        value={Math.min(currentTime, duration || 0)}
        onChange={(event) => {
          const nextTime = Number(event.target.value);
          if (audioRef.current && Number.isFinite(nextTime)) {
            audioRef.current.currentTime = nextTime;
            setCurrentTime(nextTime);
          }
        }}
        disabled={!duration}
        aria-label={t.seek}
        className="block h-1 w-full cursor-pointer appearance-none disabled:cursor-default"
        style={{
          background: `linear-gradient(to right, var(--brand-primary) 0%, var(--brand-primary) ${progress}%, #475569 ${progress}%, #475569 100%)`,
          accentColor: 'var(--brand-primary)',
        }}
      />

      <div className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6 sm:py-4">
        <div className="flex w-full min-w-0 items-start justify-between gap-3 sm:flex-1">
          <div className="min-w-0 flex-1">
            <h4 className="truncate font-semibold text-white">
              <bdi dir="auto">{track.title}</bdi>
            </h4>
            <p className="truncate text-sm text-slate-400">
              <bdi dir="auto">{track.artist}</bdi>
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              onPlayPause(false);
              onClose?.();
            }}
            aria-label={t.close}
            title={t.close}
            className="shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex w-full items-center justify-between gap-3 sm:w-auto sm:justify-start sm:gap-4">
          <button
            type="button"
            onClick={() => onPlayPause(!isPlaying)}
            aria-label={isPlaying ? t.pause : t.play}
            className="flex-shrink-0 rounded-full bg-violet-600 p-3 text-white transition-colors duration-200 hover:bg-violet-700"
          >
            {isPlaying ? (
              <Pause size={20} fill="currentColor" />
            ) : (
              <Play size={20} fill="currentColor" />
            )}
          </button>

          <div dir="ltr" className="whitespace-nowrap text-xs text-slate-300 sm:text-sm">
            {formatTime(currentTime)} / {formatTime(duration)}
          </div>

          <div className="hidden items-center gap-2 sm:flex">
            <button
              type="button"
              onClick={() => setIsMuted(!isMuted)}
              aria-label={isMuted || volume === 0 ? t.unmute : t.mute}
              className="text-slate-400 transition-colors hover:text-white"
            >
              {isMuted || volume === 0 ? (
                <VolumeX size={20} />
              ) : (
                <Volume2 size={20} />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="100"
              value={isMuted ? 0 : volume * 100}
              onChange={(event) => {
                const newVolume = parseInt(event.target.value, 10) / 100;
                setVolume(newVolume);
                setIsMuted(newVolume === 0);
              }}
              aria-label={t.mute}
              className="h-1 w-20 cursor-pointer appearance-none rounded-lg bg-slate-700 accent-violet-600"
            />
          </div>
        </div>
      </div>

      {playbackError && (
        <div className="px-6 pb-3 text-sm text-red-300">{playbackError}</div>
      )}

      <audio
        ref={audioRef}
        src={resolveAssetUrl(track.preview_url)}
        preload="metadata"
        onError={() => {
          setPlaybackError(t.loadError);
          onPlayPause(false);
        }}
        onEnded={() => onPlayPause(false)}
      />
    </div>
  );
};

export default AudioPlayer;
