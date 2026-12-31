import React, { useEffect, useRef, useState } from 'react';
import {
  Album as AlbumIcon,
  Music,
  Play,
  Settings,
  ShieldCheck,
  Trash2,
  Users,
  X,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { useTracks } from '../context/TrackContext';
import { useLanguage } from '../context/LanguageContext';
import { getApiErrorMessage } from '../utils/errors';
import useDebouncedValue from '../hooks/useDebouncedValue';

const trackGenres = [
  'Arabic House',
  'Arabic Reggaeton',
  'Lebanese Wedding',
  'Arabic Afro House',
  'Arabic Deep House',
  'Masri Wedding',
  'Dabke Remix',
  'English But Oriental',
  'Warm Up',
];

const initialTrackForm = {
  title: '',
  artist: '',
  category: 'edit',
  price: '',
  whop_plan_id: '',
  album_id: '',
  genres: [],
  tempo: '',
  is_free: false,
  track_file: null,
  preview_file: null,
  cover_file: null,
};

const readAudioDuration = (file) => new Promise((resolve, reject) => {
  const audio = new Audio();
  const objectUrl = URL.createObjectURL(file);
  const cleanup = () => {
    audio.removeAttribute('src');
    audio.load();
    URL.revokeObjectURL(objectUrl);
  };

  audio.preload = 'metadata';
  audio.onloadedmetadata = () => {
    const duration = audio.duration;
    cleanup();
    if (Number.isFinite(duration) && duration > 0) {
      resolve(Math.round(duration));
    } else {
      reject(new Error('Audio duration is unavailable'));
    }
  };
  audio.onerror = () => {
    cleanup();
    reject(new Error('Audio metadata could not be read'));
  };
  audio.src = objectUrl;
});

const AdminFullAudioPlayer = ({ source, title, lang }) => {
  const audioRef = useRef(null);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  const formatTime = (seconds) => {
    if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${String(remainingSeconds).padStart(2, '0')}`;
  };

  return (
    <div className="w-full max-w-xl">
      <audio
        ref={audioRef}
        controls
        preload="metadata"
        src={source}
        onLoadedMetadata={(event) => {
          const nextDuration = event.currentTarget.duration;
          setDuration(Number.isFinite(nextDuration) ? nextDuration : 0);
        }}
        onDurationChange={(event) => {
          const nextDuration = event.currentTarget.duration;
          setDuration(Number.isFinite(nextDuration) ? nextDuration : 0);
        }}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        className="w-full"
      />
      <div className="mt-2 flex items-center gap-3">
        <span className="min-w-11 text-xs tabular-nums text-slate-300">{formatTime(currentTime)}</span>
        <input
          type="range"
          min="0"
          max={duration || 0}
          step="0.1"
          value={Math.min(currentTime, duration || 0)}
          disabled={!duration}
          aria-label={lang === 'ar' ? `تقديم أو إرجاع ${title}` : `Seek ${title}`}
          onChange={(event) => {
            if (audioRef.current) {
              audioRef.current.currentTime = Number(event.target.value);
              setCurrentTime(audioRef.current.currentTime);
            }
          }}
          className="h-1 min-w-0 flex-1 cursor-pointer accent-[#ed5b38] disabled:cursor-not-allowed"
        />
        <span className="min-w-11 text-right text-xs tabular-nums text-slate-300">{formatTime(duration)}</span>
      </div>
    </div>
  );
};

const fieldClass =
  'w-full rounded-lg border border-[#41464b] bg-[#191c1f] px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none';
const buttonClass =
  'inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

const AdminDashboard = ({ onClose, onNavigate, onLogout }) => {
  const { user } = useAuth();
  const { lang, isRTL } = useLanguage();
  const { tracks, fetchTracks, updateTrack, removeTrack } = useTracks();
  const t = lang === 'ar' ? {
    dashboard: 'لوحة الإدارة', users: 'إدارة المستخدمين', albums: 'الألبومات', tracks: 'المقاطع', settings: 'الإعدادات',
    siteSections: 'أقسام الموقع', free: 'مجاني',
    logout: 'تسجيل الخروج', close: 'إغلاق', loading: 'جارٍ تحميل البيانات...', email: 'البريد الإلكتروني',
    name: 'الاسم', role: 'الدور', action: 'الإجراء', admin: 'مسؤول', user: 'مستخدم', saving: 'جارٍ الحفظ...',
    demote: 'إزالة صلاحية المسؤول', promote: 'ترقية إلى مسؤول', noUsers: 'لم يتم العثور على مستخدمين.',
    albumTitle: 'عنوان الألبوم', coverUrl: 'رابط الغلاف', coverFile: 'تحميل صورة الغلاف',
    coverImageLimit: 'الحد الأقصى لحجم صورة الغلاف 25 ميغابايت (PNG أو JPG أو WEBP).',
    releaseDate: 'تاريخ الإصدار', creating: 'جارٍ الإنشاء...', createAlbum: 'إنشاء ألبوم', save: 'حفظ',
    albumCover: 'غلاف الألبوم', noAlbums: 'لا توجد ألبومات بعد.', trackName: 'اسم المقطع', artist: 'الفنان',
    selectAlbum: 'اختر ألبومًا', single: 'منفرد', price: 'السعر', freeCheckbox: 'مجاني',
    trackFile: 'ملف المقطع الكامل',
    previewFile: 'ملف المعاينة', addTrack: 'إضافة مقطع', adding: 'جارٍ الإضافة...', track: 'المقطع',
    closeAddTrack: 'إغلاق النموذج', searchTracks: 'بحث',
    noTrackMatches: 'لا توجد مقاطع تطابق البحث.',
    listenFullTrack: 'استمع للأغنية كاملة', listenError: 'تعذر تشغيل الملف الكامل.',
    replaceFiles: 'تغيير ملفات الأغنية',
    replacementTrackFile: 'استبدال الملف الكامل', replacementPreviewFile: 'استبدال المعاينة',
    filesReplaced: 'تم تحديث ملفات الأغنية.', fileReplaceError: 'تعذر تحديث ملفات الأغنية.',
    genres: 'الأنواع الموسيقية', genresHint: 'اختر نوعًا واحدًا أو أكثر', tempo: 'الإيقاع',
    tempoHint: 'أدخل قيمة من 30 إلى 300', editMetadata: 'تعديل الاسم والمدة والنوع والإيقاع',
    trackTitle: 'اسم الأغنية', emptyTrackTitle: 'أدخل اسمًا للأغنية.',
    trackDuration: 'مدة الأغنية الكاملة (بالثواني)', invalidTrackDuration: 'أدخل مدة صحيحة بالثواني.',
    fillMissingDurations: 'استخراج مدة الملفات الحالية',
    missingDurationCount: (count) => `${count} مقطع بلا مدة محفوظة`,
    durationBackfillComplete: (count) => `تم تحديث مدة ${count} مقطع.`,
    durationBackfillPartial: (ids) => `تعذر قراءة مدة المقاطع: ${ids.join('، ')}. يمكنك إدخالها يدويًا من تفاصيل كل مقطع.`,
    operations: 'الإجراءات', noTracks: 'لا توجد مقاطع بعد.', adminAccount: 'حساب المسؤول', addTrackToAlbum: 'إضافة أغنية', paid: 'مدفوع',
    settingsDescription: 'تتم إدارة إعدادات البريد الإلكتروني والتخزين من متغيرات بيئة الخادم لأسباب أمنية، ولا تظهر هنا.',
    invalidPrice: 'يجب أن يكون سعر المقطع رقمًا صالحًا أكبر من صفر.',
    requiredTrackFiles: 'ملف المقطع وملف المعاينة مطلوبان.',
    trackDurationError: 'تعذر قراءة مدة ملف الأغنية الكامل. تحقق من الملف ثم أعد المحاولة.',
    paidTrackFields: 'السعر ومعرّف خطة Whop مطلوبان للمقاطع المدفوعة.',
    paidPlanRequired: 'أدخل معرّف خطة Whop مثل plan_... للمقطع المدفوع.',
    deleteAlbumConfirm: (title) => `هل تريد حذف الألبوم "${title}"؟ ستبقى المقاطع كإصدارات منفردة.`,
    deleteTrackConfirm: (title) => `هل تريد حذف المقطع "${title}"؟ لن يمكن حذف مقطع مرتبط بعملية شراء سابقة.`,
    trackPurchaseDeleteBlocked: 'لا يمكن حذف هذا المقطع لأنه مرتبط بعملية شراء سابقة، وذلك للحفاظ على سجل العميل وتنزيلاته.',
    roleAdmin: 'تمت ترقية المستخدم إلى مسؤول.', roleUser: 'تمت إزالة صلاحية المسؤول.',
    roleError: 'تعذر تحديث دور المستخدم.', loadError: 'تعذر تحميل البيانات.',
    albumCreated: 'تم إنشاء الألبوم.', albumCreateError: 'تعذر إنشاء الألبوم.',
    albumUpdated: 'تم تحديث الألبوم.', albumUpdateError: 'تعذر تحديث الألبوم.',
    albumDeleted: 'تم حذف الألبوم؛ وحُفظت المقاطع كإصدارات منفردة.', albumDeleteError: 'تعذر حذف الألبوم.',
    trackUpdated: 'تم تحديث معلومات المقطع.', trackUpdateError: 'تعذر تحديث المقطع.',
    trackDeleted: 'تم حذف المقطع.', trackDeleteError: 'تعذر حذف المقطع.',
    trackAdded: 'تمت إضافة المقطع إلى المكتبة.', trackAddError: 'تعذر إضافة المقطع.',
    whopPlanId: 'معرّف خطة Whop',
    whopPlanHint: 'أنشئ خطة لمرة واحدة بالدولار لكل مقطع مدفوع في Whop، ثم الصق معرّف plan_ هنا. اجعل السعر مطابقًا للسعر المعروض.',
    webhookSetup: 'إعداد Webhook في Whop',
    whopSetupInstructions: 'في Whop Dashboard > Developer > Webhooks، أضف عنوان الموقع العام /api/v1/webhooks/whop واشترك في payment.succeeded. انسخ سر التوقيع كاملًا بما فيه البادئة ws_ أو whsec_ إلى WHOP_WEBHOOK_SECRET في Railway، من دون علامات اقتباس.',
  } : {
    dashboard: 'Admin Dashboard', users: 'User Management', albums: 'Albums', tracks: 'Tracks', settings: 'Settings',
    siteSections: 'Site sections', free: 'Free',
    logout: 'Log out', close: 'Close', loading: 'Loading data...', email: 'Email', name: 'Name', role: 'Role',
    action: 'Action', admin: 'Admin', user: 'User', saving: 'Saving...', demote: 'Remove admin role',
    promote: 'Promote to admin', noUsers: 'No users found.', albumTitle: 'Album title',
    coverUrl: 'Cover image URL', coverFile: 'Upload cover image', releaseDate: 'Release date',
    coverImageLimit: 'Cover images can be up to 25 MB (PNG, JPG, or WEBP).',
    creating: 'Creating...', createAlbum: 'Create album', save: 'Save', albumCover: 'Album cover',
    noAlbums: 'No albums yet.', trackName: 'Track title', artist: 'Artist', selectAlbum: 'Select album',
    single: 'Single', price: 'Price', freeCheckbox: 'Free',
    trackFile: 'Full track file',
    previewFile: 'Preview file', addTrack: 'Add track', adding: 'Adding...', track: 'Track',
    closeAddTrack: 'Close form', searchTracks: 'Search',
    noTrackMatches: 'No uploaded tracks match your search.',
    listenFullTrack: 'Listen to full track', listenError: 'Could not play the full track.',
    replaceFiles: 'Replace audio files',
    replacementTrackFile: 'Replace full track', replacementPreviewFile: 'Replace preview',
    filesReplaced: 'Track files updated.', fileReplaceError: 'Could not update track files.',
    genres: 'Genres', genresHint: 'Choose one or more genres', tempo: 'Tempo',
    tempoHint: 'Enter a value between 30 and 300', editMetadata: 'Edit title, duration, genres and tempo',
    trackTitle: 'Track title', emptyTrackTitle: 'Enter a track title.',
    trackDuration: 'Full track duration (seconds)', invalidTrackDuration: 'Enter a valid duration in seconds.',
    fillMissingDurations: 'Read durations from existing audio files',
    missingDurationCount: (count) => `${count} track(s) missing a saved duration`,
    durationBackfillComplete: (count) => `Updated durations for ${count} track(s).`,
    durationBackfillPartial: (ids) => `Could not read duration for track IDs: ${ids.join(', ')}. You can enter them manually in each track's details.`,
    operations: 'Actions', noTracks: 'No tracks yet.', adminAccount: 'Administrator account', addTrackToAlbum: 'Add song', paid: 'Paid',
    settingsDescription: 'Email and storage settings are managed through server environment variables for security and are not displayed here.',
    invalidPrice: 'Track price must be a valid number greater than zero.',
    requiredTrackFiles: 'Track and preview files are required.',
    trackDurationError: 'Could not read the full track duration. Check the audio file and try again.',
    paidTrackFields: 'Paid tracks require a price and Whop plan ID.',
    paidPlanRequired: 'Enter the Whop plan ID (plan_...) for this paid track.',
    deleteAlbumConfirm: (title) => `Delete album "${title}"? Its tracks will remain as singles.`,
    deleteTrackConfirm: (title) => `Delete track "${title}"? A track linked to a previous purchase cannot be deleted.`,
    trackPurchaseDeleteBlocked: 'This track is linked to a previous customer purchase, so it cannot be deleted without breaking their order history or downloads.',
    roleAdmin: 'User promoted to admin.', roleUser: 'Admin role removed.',
    roleError: 'Could not update user role.', loadError: 'Could not load data.',
    albumCreated: 'Album created.', albumCreateError: 'Could not create album.',
    albumUpdated: 'Album updated.', albumUpdateError: 'Could not update album.',
    albumDeleted: 'Album deleted; its tracks were kept as singles.', albumDeleteError: 'Could not delete album.',
    trackUpdated: 'Track information updated.', trackUpdateError: 'Could not update track.',
    trackDeleted: 'Track deleted.', trackDeleteError: 'Could not delete track.',
    trackAdded: 'Track added to the catalog.', trackAddError: 'Could not add track.',
    whopPlanId: 'Whop plan ID',
    whopPlanHint: 'Create a one-time USD plan for each paid track in Whop, then paste its plan_ ID here. Keep its price equal to the displayed track price.',
    webhookSetup: 'Whop webhook setup',
    whopSetupInstructions: 'In Whop Dashboard > Developer > Webhooks, add the public site URL /api/v1/webhooks/whop and subscribe to payment.succeeded. Copy the full signing secret, including its ws_ or whsec_ prefix, into Railway as WHOP_WEBHOOK_SECRET without quotation marks.',
  };
  const [tab, setTab] = useState('users');
  const [users, setUsers] = useState([]);
  const [albums, setAlbums] = useState([]);
  const [albumDrafts, setAlbumDrafts] = useState({});
  const [trackDrafts, setTrackDrafts] = useState({});
  const [trackForm, setTrackForm] = useState(initialTrackForm);
  const [trackFormOpen, setTrackFormOpen] = useState(false);
  const [trackSearchQuery, setTrackSearchQuery] = useState('');
  const debouncedTrackSearchQuery = useDebouncedValue(trackSearchQuery);
  const [replacementFiles, setReplacementFiles] = useState({});
  const [adminAudio, setAdminAudio] = useState(null);
  const [loadingAudioId, setLoadingAudioId] = useState(null);
  const audioObjectUrl = useRef(null);
  const [newAlbum, setNewAlbum] = useState({ title: '', cover_image_url: '', cover_file: null, release_date: '' });
  const [loading, setLoading] = useState(false);
  const [savingKey, setSavingKey] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [userResponse, albumResponse] = await Promise.all([
        api.get('/users'),
        api.get('/albums'),
      ]);
      setUsers(userResponse.data);
      setAlbums(albumResponse.data);
      setAlbumDrafts(Object.fromEntries(
        albumResponse.data.map((album) => [album.id, {
          title: album.title,
          cover_image_url: album.cover_image_url || '',
          release_date: album.release_date || '',
        }]),
      ));
    } catch (requestError) {
      setError(getApiErrorMessage(requestError, t.loadError));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    void fetchTracks();
  }, []);

  useEffect(() => () => {
    if (audioObjectUrl.current) URL.revokeObjectURL(audioObjectUrl.current);
  }, []);

  const showError = (requestError, fallback) => {
    setNotice('');
    setError(getApiErrorMessage(requestError, fallback));
  };

  const saveRole = async (target, role) => {
    setSavingKey(`user-${target.id}`);
    setError('');
    setNotice('');
    try {
      const response = await api.put(`/api/v1/users/${target.id}/role`, { role });
      setUsers((current) => current.map((item) => item.id === target.id ? response.data : item));
      setNotice(role === 'admin' ? t.roleAdmin : t.roleUser);
    } catch (requestError) {
      showError(requestError, t.roleError);
    } finally {
      setSavingKey('');
    }
  };

  const createAlbum = async (event) => {
    event.preventDefault();
    setSavingKey('new-album');
    setError('');
    setNotice('');
    try {
      let coverImageUrl = newAlbum.cover_image_url.trim() || null;
      if (newAlbum.cover_file) {
        const upload = new FormData();
        upload.append('cover_file', newAlbum.cover_file);
        const uploadResponse = await api.post('/albums/cover-upload', upload, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        coverImageUrl = uploadResponse.data.cover_image_url;
      }
      await api.post('/albums', {
        title: newAlbum.title.trim(),
        cover_image_url: coverImageUrl,
        release_date: newAlbum.release_date || null,
      });
      setNewAlbum({ title: '', cover_image_url: '', cover_file: null, release_date: '' });
      await loadData();
      setNotice(t.albumCreated);
    } catch (requestError) {
      showError(requestError, t.albumCreateError);
    } finally {
      setSavingKey('');
    }
  };

  const saveAlbum = async (albumId) => {
    setSavingKey(`album-${albumId}`);
    setError('');
    setNotice('');
    try {
      const draft = albumDrafts[albumId];
      let coverImageUrl = draft.cover_image_url.trim() || null;
      if (draft.cover_file) {
        const upload = new FormData();
        upload.append('cover_file', draft.cover_file);
        const uploadResponse = await api.post('/albums/cover-upload', upload, {
          headers: { 'Content-Type': 'multipart/form-data' },
        });
        coverImageUrl = uploadResponse.data.cover_image_url;
      }
      const response = await api.put(`/albums/${albumId}`, {
        title: draft.title.trim(),
        cover_image_url: coverImageUrl,
        release_date: draft.release_date || null,
      });
      setAlbums((current) => current.map((album) => album.id === albumId ? response.data : album));
      setAlbumDrafts((current) => ({
        ...current,
        [albumId]: { ...draft, cover_image_url: response.data.cover_image_url || '', cover_file: null },
      }));
      setNotice(t.albumUpdated);
    } catch (requestError) {
      showError(requestError, t.albumUpdateError);
    } finally {
      setSavingKey('');
    }
  };

  const deleteAlbum = async (album) => {
    if (!window.confirm(t.deleteAlbumConfirm(album.title))) return;
    setSavingKey(`album-${album.id}`);
    setError('');
    setNotice('');
    try {
      await api.delete(`/albums/${album.id}`);
      setAlbums((current) => current.filter((item) => item.id !== album.id));
      setTrackDrafts((current) => Object.fromEntries(
        Object.entries(current).map(([id, draft]) => [
          id,
          draft.album_id === String(album.id) ? { ...draft, album_id: '' } : draft,
        ]),
      ));
      await fetchTracks();
      setNotice(t.albumDeleted);
    } catch (requestError) {
      showError(requestError, t.albumDeleteError);
    } finally {
      setSavingKey('');
    }
  };

  const updateTrackDraft = (track, key, value) => {
    setTrackDrafts((current) => ({
      ...current,
      [track.id]: {
        title: track.title,
        album_id: String(track.album_id || ''),
        price: String(track.price),
        whop_plan_id: String(track.whop_plan_id || ''),
        genres: [...(track.genres || [])],
        tempo: track.tempo == null ? '' : String(track.tempo),
        duration: track.duration == null ? '' : String(track.duration),
        ...current[track.id],
        [key]: value,
      },
    }));
  };

  const saveTrack = async (track) => {
    const draft = trackDrafts[track.id] || {
      title: track.title,
      album_id: String(track.album_id || ''),
      price: String(track.price),
      whop_plan_id: String(track.whop_plan_id || ''),
      genres: [...(track.genres || [])],
      tempo: track.tempo == null ? '' : String(track.tempo),
      duration: track.duration == null ? '' : String(track.duration),
    };
    if (!draft.title.trim()) {
      setError(t.emptyTrackTitle);
      setNotice('');
      return;
    }
    const price = Number(draft.price);
    if (!Number.isFinite(price) || price < 0 || (!track.is_free && price <= 0)) {
      setError(t.invalidPrice);
      setNotice('');
      return;
    }
    if (!track.is_free && !draft.whop_plan_id.trim()) {
      setError(t.paidPlanRequired);
      setNotice('');
      return;
    }
    if (draft.tempo && (!Number.isInteger(Number(draft.tempo)) || Number(draft.tempo) < 30 || Number(draft.tempo) > 300)) {
      setError(t.tempoHint);
      setNotice('');
      return;
    }
    if (draft.duration && (!Number.isInteger(Number(draft.duration)) || Number(draft.duration) < 1 || Number(draft.duration) > 86400)) {
      setError(t.invalidTrackDuration);
      setNotice('');
      return;
    }
    setSavingKey(`track-${track.id}`);
    setError('');
    setNotice('');
    try {
      const response = await api.put(`/tracks/${track.id}`, {
        title: draft.title.trim(),
        album_id: draft.album_id ? Number(draft.album_id) : null,
        price: track.is_free ? 0 : Number(price.toFixed(2)),
        whop_plan_id: draft.whop_plan_id.trim() || null,
        genres: draft.genres,
        tempo: draft.tempo ? Number(draft.tempo) : null,
        duration: draft.duration ? Number(draft.duration) : null,
      });
      updateTrack(response.data);
      setNotice(t.trackUpdated);
    } catch (requestError) {
      showError(requestError, t.trackUpdateError);
    } finally {
      setSavingKey('');
    }
  };

  const deleteTrack = async (track) => {
    if (!window.confirm(t.deleteTrackConfirm(track.title))) return;
    setSavingKey(`track-${track.id}`);
    setError('');
    setNotice('');
    try {
      await api.delete(`/tracks/${track.id}`);
      removeTrack(track.id);
      setNotice(t.trackDeleted);
    } catch (requestError) {
      if (requestError.response?.status === 409) {
        setNotice('');
        setError(t.trackPurchaseDeleteBlocked);
      } else {
        showError(requestError, t.trackDeleteError);
      }
    } finally {
      setSavingKey('');
    }
  };

  const listenToFullTrack = async (track) => {
    setLoadingAudioId(track.id);
    setError('');
    setNotice('');
    try {
      const { data } = await api.get(`/tracks/${track.id}/admin-audio`);
      let source = data.url;
      if (source.startsWith('/')) {
        const { data: audioBlob } = await api.get(source, { responseType: 'blob' });
        if (audioObjectUrl.current) URL.revokeObjectURL(audioObjectUrl.current);
        source = URL.createObjectURL(audioBlob);
        audioObjectUrl.current = source;
      } else if (audioObjectUrl.current) {
        URL.revokeObjectURL(audioObjectUrl.current);
        audioObjectUrl.current = null;
      }
      setAdminAudio({ id: track.id, title: track.title, source });
    } catch (requestError) {
      showError(requestError, t.listenError);
    } finally {
      setLoadingAudioId(null);
    }
  };

  const replaceTrackFiles = async (track) => {
    const files = replacementFiles[track.id] || {};
    if (!files.track_file && !files.preview_file) {
      setError(t.fileReplaceError);
      setNotice('');
      return;
    }
    const formData = new FormData();
    if (files.track_file) formData.append('track_file', files.track_file);
    if (files.preview_file) formData.append('preview_file', files.preview_file);
    setSavingKey(`track-files-${track.id}`);
    setError('');
    setNotice('');
    try {
      const { data } = await api.put(`/tracks/${track.id}/files`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      updateTrack(data);
      setReplacementFiles((current) => ({
        ...current,
        [track.id]: { version: (current[track.id]?.version || 0) + 1 },
      }));
      setNotice(t.filesReplaced);
    } catch (requestError) {
      showError(requestError, t.fileReplaceError);
    } finally {
      setSavingKey('');
    }
  };

  const fillMissingTrackDurations = async () => {
    setSavingKey('track-durations');
    setError('');
    setNotice('');
    try {
      const { data } = await api.post('/tracks/backfill-durations');
      await fetchTracks();
      const completion = t.durationBackfillComplete(data.updated_count);
      setNotice(data.failed_track_ids.length
        ? `${completion} ${t.durationBackfillPartial(data.failed_track_ids)}`
        : completion);
    } catch (requestError) {
      showError(requestError, t.trackUpdateError);
    } finally {
      setSavingKey('');
    }
  };

  const submitTrack = async (event) => {
    event.preventDefault();
    if (!trackForm.track_file || !trackForm.preview_file) {
      setError(t.requiredTrackFiles);
      return;
    }
    if (!trackForm.is_free && !trackForm.price) {
      setError(t.paidTrackFields);
      return;
    }
    if (!trackForm.is_free && !trackForm.whop_plan_id.trim()) {
      setError(t.paidPlanRequired);
      return;
    }
    if (trackForm.tempo && (!Number.isInteger(Number(trackForm.tempo)) || Number(trackForm.tempo) < 30 || Number(trackForm.tempo) > 300)) {
      setError(t.tempoHint);
      return;
    }
    setSavingKey('new-track');
    setError('');
    setNotice('');
    try {
      let duration;
      try {
        duration = await readAudioDuration(trackForm.track_file);
      } catch {
        setError(t.trackDurationError);
        return;
      }
      const data = new FormData();
      data.append('title', trackForm.title);
      data.append('artist', trackForm.artist);
      data.append('category', trackForm.category);
      data.append('price', trackForm.is_free ? '0' : trackForm.price);
      data.append('is_free', String(trackForm.is_free));
      data.append('duration', String(duration));
      trackForm.genres.forEach((genre) => data.append('genres', genre));
      if (trackForm.tempo) data.append('tempo', trackForm.tempo);
      if (!trackForm.is_free) {
        data.append('whop_plan_id', trackForm.whop_plan_id.trim());
      }
      if (trackForm.album_id) data.append('album_id', trackForm.album_id);
      data.append('track_file', trackForm.track_file);
      data.append('preview_file', trackForm.preview_file);
      if (trackForm.cover_file) data.append('cover_file', trackForm.cover_file);
      await api.post('/tracks/upload', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      setTrackForm(initialTrackForm);
      setTrackFormOpen(false);
      await fetchTracks();
      setNotice(t.trackAdded);
    } catch (requestError) {
      showError(requestError, t.trackAddError);
    } finally {
      setSavingKey('');
    }
  };

  const tabs = [
    { id: 'users', label: t.users, icon: Users },
    { id: 'albums', label: t.albums, icon: AlbumIcon },
    { id: 'tracks', label: t.tracks, icon: Music },
    { id: 'settings', label: t.settings, icon: Settings },
  ];
  const normalizedTrackSearch = debouncedTrackSearchQuery.trim().toLowerCase();
  const filteredTracks = tracks.filter((track) => (
    !normalizedTrackSearch
    || track.title.toLowerCase().includes(normalizedTrackSearch)
    || track.artist.toLowerCase().includes(normalizedTrackSearch)
  ));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2 sm:p-5" onClick={onClose}>
      <section
        className="flex h-[min(94vh,960px)] w-full max-w-7xl overflow-hidden rounded-2xl border border-[#41464b] bg-[#1d2023] text-slate-100 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        aria-label={t.dashboard}
        dir={isRTL ? 'rtl' : 'ltr'}
      >
        <aside className="hidden w-64 shrink-0 flex-col border-r border-[#383c40] bg-[#222529] p-5 md:flex">
          <div className="mb-9">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300">DJ Bilal</p>
            <h1 className="mt-2 text-xl font-bold">{t.dashboard}</h1>
          </div>
          <nav className="space-y-2" aria-label={t.dashboard}>
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => { setTab(id); setError(''); setNotice(''); }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-start text-sm font-semibold transition-colors ${
                  tab === id ? 'bg-violet-600 text-white' : 'text-slate-300 hover:bg-[#303438]'
                }`}
              >
                <Icon size={18} />
                {label}
              </button>
            ))}
          </nav>
          <div className="mt-8 border-t border-[#383c40] pt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-slate-500">{t.siteSections}</p>
            {[
              ['albums', t.albums],
              ['free', t.free],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => { onNavigate?.(id); onClose?.(); }}
                className="block w-full rounded-lg px-3 py-2 text-start text-sm text-[#aeb2b5] hover:bg-[#303438] hover:text-white"
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-auto border-t border-[#383c40] pt-4">
            <p className="truncate text-xs text-slate-400">{user?.email}</p>
            <button type="button" onClick={onLogout} className={`${buttonClass} mt-3 w-full bg-slate-800 text-slate-200 hover:bg-slate-700`}>
              {t.logout}
            </button>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 flex-col">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 px-4 py-4 sm:px-7">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-violet-300">{t.dashboard}</p>
              <h2 className="mt-1 text-xl font-bold sm:text-2xl">{tabs.find((item) => item.id === tab)?.label}</h2>
            </div>
            <button type="button" onClick={onClose} aria-label={t.close} className="rounded-lg p-2 text-slate-400 hover:bg-slate-800 hover:text-white">
              <X size={20} />
            </button>
            <nav className="flex w-full gap-2 overflow-x-auto md:hidden" aria-label={t.dashboard}>
              {tabs.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" onClick={() => { setTab(id); setError(''); setNotice(''); }}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold ${
                    tab === id ? 'bg-violet-600 text-white' : 'bg-[#303438] text-slate-300'
                  }`}>
                  <Icon size={15} />{label}
                </button>
              ))}
            </nav>
          </header>

          <div className="flex-1 overflow-y-auto p-4 sm:p-7">
            {notice && <p role="status" className="mb-4 rounded-lg border border-emerald-700/60 bg-emerald-950/50 px-4 py-3 text-sm text-emerald-300">{notice}</p>}
            {error && <p role="alert" className="mb-4 rounded-lg border border-red-700/60 bg-red-950/50 px-4 py-3 text-sm text-red-300">{error}</p>}
            {loading ? (
              <p className="py-12 text-center text-sm text-slate-400">{t.loading}</p>
            ) : (
              <>
                {tab === 'users' && (
                  <div className="overflow-hidden rounded-xl border border-slate-800">
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[680px] text-start text-sm">
                        <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400">
                          <tr><th className="px-5 py-4">{t.email}</th><th className="px-5 py-4">{t.name}</th><th className="px-5 py-4">{t.role}</th><th className="px-5 py-4 text-end">{t.action}</th></tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {users.map((item) => (
                            <tr key={item.id} className="bg-slate-950 hover:bg-slate-900/70">
                              <td className="px-5 py-4 font-medium text-white">{item.email}</td>
                              <td className="px-5 py-4 text-slate-300">{item.full_name || '—'}</td>
                              <td className="px-5 py-4"><span className="rounded-full bg-slate-800 px-2.5 py-1 text-xs">{item.is_admin ? t.admin : t.user}</span></td>
                              <td className="px-5 py-4 text-end">
                                <button type="button" disabled={savingKey === `user-${item.id}` || (item.is_admin && item.id === user?.id)}
                                  onClick={() => saveRole(item, item.is_admin ? 'user' : 'admin')}
                                  className={`${buttonClass} ${item.is_admin ? 'bg-amber-700 hover:bg-amber-600' : 'bg-emerald-700 hover:bg-emerald-600'}`}>
                                  <ShieldCheck size={15} />
                                  {savingKey === `user-${item.id}` ? t.saving : item.is_admin ? t.demote : t.promote}
                                </button>
                              </td>
                            </tr>
                          ))}
                          {!users.length && <tr><td colSpan="4" className="px-5 py-10 text-center text-slate-400">{t.noUsers}</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {tab === 'albums' && (
                  <div className="space-y-6">
                    <form onSubmit={createAlbum} className="grid gap-3 rounded-xl border border-[#41423c] bg-[#252622] p-4 md:grid-cols-[1.2fr_1.5fr_1fr_auto] md:items-end">
                      <label className="text-xs font-semibold text-slate-400">{t.albumTitle}<input className={`${fieldClass} mt-2`} required value={newAlbum.title} onChange={(event) => setNewAlbum({ ...newAlbum, title: event.target.value })} /></label>
                      <label className="text-xs font-semibold text-slate-400">{t.coverUrl}<input type="url" className={`${fieldClass} mt-2`} value={newAlbum.cover_image_url} onChange={(event) => setNewAlbum({ ...newAlbum, cover_image_url: event.target.value })} /></label>
                      <label className="text-xs font-semibold text-slate-400">{t.coverFile}<input type="file" accept="image/png,image/jpeg,image/webp" className="mt-2 block w-full text-sm" onChange={(event) => setNewAlbum({ ...newAlbum, cover_file: event.target.files?.[0] || null })} /><span className="mt-1 block font-normal leading-5 text-slate-500">{t.coverImageLimit}</span></label>
                      <label className="text-xs font-semibold text-slate-400">{t.releaseDate}<input type="date" className={`${fieldClass} mt-2`} value={newAlbum.release_date} onChange={(event) => setNewAlbum({ ...newAlbum, release_date: event.target.value })} /></label>
                      <button disabled={savingKey === 'new-album'} className={`${buttonClass} bg-violet-600 text-white hover:bg-violet-700`}>{savingKey === 'new-album' ? t.creating : t.createAlbum}</button>
                    </form>
                    <div className="overflow-hidden rounded-xl border border-slate-800">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[850px] text-start text-sm">
                          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="px-4 py-4">{t.albums}</th><th className="px-4 py-4">{t.albumCover}</th><th className="px-4 py-4">{t.releaseDate}</th><th className="px-4 py-4 text-end">{t.operations}</th></tr></thead>
                          <tbody className="divide-y divide-slate-800">
                            {albums.map((album) => {
                              const draft = albumDrafts[album.id] || { title: album.title, cover_image_url: album.cover_image_url || '', release_date: album.release_date || '', cover_file: null };
                              return <tr key={album.id} className="bg-slate-950">
                                <td className="px-4 py-3"><input className={fieldClass} value={draft.title || ''} onChange={(event) => setAlbumDrafts((current) => ({ ...current, [album.id]: { ...draft, title: event.target.value } }))} /></td>
                                <td className="px-4 py-3"><input type="url" aria-label={t.coverUrl} className={`${fieldClass} mb-2`} value={draft.cover_image_url || ''} onChange={(event) => setAlbumDrafts((current) => ({ ...current, [album.id]: { ...draft, cover_image_url: event.target.value } }))} /><input type="file" accept="image/png,image/jpeg,image/webp" aria-label={t.coverFile} className="block w-full text-xs" onChange={(event) => setAlbumDrafts((current) => ({ ...current, [album.id]: { ...draft, cover_file: event.target.files?.[0] || null } }))} /></td>
                                <td className="px-4 py-3"><input type="date" className={fieldClass} value={draft.release_date || ''} onChange={(event) => setAlbumDrafts((current) => ({ ...current, [album.id]: { ...draft, release_date: event.target.value } }))} /></td>
                                <td className="px-4 py-3"><div className="flex justify-end gap-2">
                                  <button type="button" onClick={() => { setTrackForm({ ...initialTrackForm, album_id: String(album.id) }); setTrackFormOpen(true); setTab('tracks'); setError(''); setNotice(''); }} className={`${buttonClass} bg-violet-600 text-white hover:bg-violet-700`}><Plus size={15} />{t.addTrackToAlbum}</button>
                                  <button type="button" disabled={savingKey === `album-${album.id}`} onClick={() => saveAlbum(album.id)} className={`${buttonClass} bg-slate-800 text-white hover:bg-slate-700`}>{t.save}</button>
                                  <button type="button" disabled={savingKey === `album-${album.id}`} onClick={() => deleteAlbum(album)} aria-label={`${t.albums}: ${album.title}`} className={`${buttonClass} bg-red-950 text-red-300 hover:bg-red-900`}><Trash2 size={16} /></button>
                                </div></td>
                              </tr>;
                            })}
                            {!albums.length && <tr><td colSpan="4" className="px-4 py-10 text-center text-slate-400">{t.noAlbums}</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {tab === 'tracks' && (
                  <div className="space-y-6">
                    {adminAudio && (
                      <section className="flex flex-wrap items-center gap-4 rounded-xl border border-[#c8644b]/40 bg-[#c8644b]/10 p-4">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold uppercase tracking-wide text-[#e2a18e]">{t.listenFullTrack}</p>
                          <p className="mt-1 truncate font-semibold text-white">{adminAudio.title}</p>
                        </div>
                        <AdminFullAudioPlayer
                          key={adminAudio.source}
                          source={adminAudio.source}
                          title={adminAudio.title}
                          lang={lang}
                        />
                      </section>
                    )}
                    <section className="grid gap-4 rounded-xl border border-[#41464b] bg-[#202427] p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                      <label className="block text-xs font-semibold text-slate-400">
                        {t.searchTracks}
                        <span className="relative mt-2 block">
                          <Search
                            size={17}
                            aria-hidden="true"
                            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 ${isRTL ? 'right-3' : 'left-3'}`}
                          />
                          <input
                            type="search"
                            value={trackSearchQuery}
                            onChange={(event) => setTrackSearchQuery(event.target.value)}
                            placeholder={t.searchTracks}
                            aria-label={t.searchTracks}
                            className={`${fieldClass} py-2.5 ${isRTL ? 'pr-10 text-right' : 'pl-10'}`}
                          />
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center justify-between gap-3 md:justify-end">
                        <p className="text-sm text-slate-300">
                          {t.missingDurationCount(tracks.filter((track) => !track.duration).length)}
                        </p>
                        <button
                          type="button"
                          disabled={savingKey === 'track-durations' || !tracks.some((track) => !track.duration)}
                          onClick={() => void fillMissingTrackDurations()}
                          className={`${buttonClass} border border-[#c8644b]/40 bg-[#c8644b]/10 text-[#e2a18e] hover:bg-[#c8644b]/20`}
                        >
                          <RefreshCw size={15} className={savingKey === 'track-durations' ? 'animate-spin' : ''} />
                          {t.fillMissingDurations}
                        </button>
                      </div>
                    </section>
                    <section className="overflow-hidden rounded-xl border border-[#41423c] bg-[#252622]">
                      <button
                        type="button"
                        aria-expanded={trackFormOpen}
                        onClick={() => setTrackFormOpen((open) => !open)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-4 text-start font-semibold text-white hover:bg-white/[0.03]"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Plus size={17} className="text-[#e2a18e]" />
                          {trackFormOpen ? t.closeAddTrack : t.addTrack}
                        </span>
                        <span className="text-xs font-normal text-slate-400">{tracks.length} {t.tracks.toLowerCase()}</span>
                      </button>
                      {trackFormOpen && (
                    <form onSubmit={submitTrack} className="grid gap-4 border-t border-[#41423c] p-4 sm:grid-cols-2 lg:grid-cols-3">
                      <label className="text-xs font-semibold text-slate-400">{t.trackName}<input className={`${fieldClass} mt-2`} required value={trackForm.title} onChange={(event) => setTrackForm({ ...trackForm, title: event.target.value })} /></label>
                      <label className="text-xs font-semibold text-slate-400">{t.artist}<input className={`${fieldClass} mt-2`} required value={trackForm.artist} onChange={(event) => setTrackForm({ ...trackForm, artist: event.target.value })} /></label>
                      <label className="text-xs font-semibold text-slate-400">{t.selectAlbum}
                        <select className={`${fieldClass} mt-2`} value={trackForm.album_id} onChange={(event) => setTrackForm({ ...trackForm, album_id: event.target.value })}>
                          <option value="">{t.single}</option>{albums.map((album) => <option key={album.id} value={album.id}>{album.title}</option>)}
                        </select>
                      </label>
                      <label className="text-xs font-semibold text-slate-400">{t.price}<input type="number" step="0.01" min="0" required={!trackForm.is_free} disabled={trackForm.is_free} className={`${fieldClass} mt-2`} value={trackForm.is_free ? '0' : trackForm.price} onChange={(event) => setTrackForm({ ...trackForm, price: event.target.value })} /></label>
                      {!trackForm.is_free && <label className="text-xs font-semibold text-slate-400">{t.whopPlanId}<input type="text" required maxLength={255} placeholder="plan_..." className={`${fieldClass} mt-2`} value={trackForm.whop_plan_id} onChange={(event) => setTrackForm({ ...trackForm, whop_plan_id: event.target.value })} /><span className="mt-1 block font-normal leading-5 text-slate-500">{t.whopPlanHint}</span></label>}
                      <label className="flex items-center gap-2 self-end rounded-lg border border-slate-700 p-3 text-sm text-slate-300"><input type="checkbox" checked={trackForm.is_free} onChange={(event) => {
                        const isFree = event.target.checked;
                        setTrackForm({
                          ...trackForm,
                          is_free: isFree,
                          category: isFree && trackForm.category === 'edit'
                            ? 'remix'
                            : !isFree && ['simple-pack', 'vst'].includes(trackForm.category)
                              ? 'edit'
                              : trackForm.category,
                        });
                      }} />{t.freeCheckbox}</label>
                      <label className="text-xs font-semibold text-slate-400">{t.trackFile}<input type="file" accept="audio/*" required className="mt-2 block w-full text-sm" onChange={(event) => setTrackForm({ ...trackForm, track_file: event.target.files?.[0] || null })} /></label>
                      <label className="text-xs font-semibold text-slate-400">{t.previewFile}<input type="file" accept="audio/*" required className="mt-2 block w-full text-sm" onChange={(event) => setTrackForm({ ...trackForm, preview_file: event.target.files?.[0] || null })} /></label>
                      <label className="text-xs font-semibold text-slate-400">{t.albumCover}<input type="file" accept="image/png,image/jpeg,image/webp" className="mt-2 block w-full text-sm" onChange={(event) => setTrackForm({ ...trackForm, cover_file: event.target.files?.[0] || null })} /><span className="mt-1 block font-normal leading-5 text-slate-500">{t.coverImageLimit}</span></label>
                      <label className="text-xs font-semibold text-slate-400">{t.tempo}
                        <input type="number" min="30" max="300" step="1" inputMode="numeric" placeholder="120" className={`${fieldClass} mt-2`} value={trackForm.tempo} onChange={(event) => setTrackForm({ ...trackForm, tempo: event.target.value })} />
                        <span className="mt-1 block font-normal leading-5 text-slate-500">{t.tempoHint}</span>
                      </label>
                      <fieldset className="rounded-lg border border-slate-700 p-3 sm:col-span-2 lg:col-span-3">
                        <legend className="px-1 text-xs font-semibold text-slate-300">{t.genres}</legend>
                        <p className="mb-3 text-xs text-slate-500">{t.genresHint}</p>
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                          {trackGenres.map((genre) => (
                            <label key={genre} className="flex min-h-10 items-center gap-2 rounded-lg border border-white/[0.06] bg-black/10 px-3 py-2 text-xs text-slate-200">
                              <input
                                type="checkbox"
                                checked={trackForm.genres.includes(genre)}
                                onChange={(event) => setTrackForm((current) => ({
                                  ...current,
                                  genres: event.target.checked
                                    ? [...current.genres, genre]
                                    : current.genres.filter((item) => item !== genre),
                                }))}
                              />
                              {genre}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <div className="sm:col-span-2 lg:col-span-3"><button disabled={savingKey === 'new-track'} className={`${buttonClass} bg-violet-600 px-5 text-white hover:bg-violet-700`}>{savingKey === 'new-track' ? t.adding : t.addTrack}</button></div>
                    </form>
                      )}
                    </section>

                    <div className="overflow-hidden rounded-xl border border-slate-800">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[850px] text-start text-sm">
                          <thead className="bg-slate-900 text-xs uppercase tracking-wide text-slate-400"><tr><th className="px-4 py-4">{t.track}</th><th className="px-4 py-4">{t.albums}</th><th className="px-4 py-4">{t.price}</th><th className="px-4 py-4">{t.whopPlanId}</th><th className="px-4 py-4 text-end">{t.operations}</th></tr></thead>
                          <tbody className="divide-y divide-slate-800">
                            {filteredTracks.map((track) => {
                              const draft = trackDrafts[track.id] || {
                                title: track.title,
                                album_id: String(track.album_id || ''),
                                price: String(track.price),
                                whop_plan_id: String(track.whop_plan_id || ''),
                                genres: [...(track.genres || [])],
                                tempo: track.tempo == null ? '' : String(track.tempo),
                                duration: track.duration == null ? '' : String(track.duration),
                              };
                              return <tr key={track.id} className="bg-slate-950">
                                <td className="px-4 py-3">
                                  <p className="font-semibold text-white">{track.title}</p>
                                  <p className="text-xs text-slate-400">{track.artist} · {track.is_free ? t.free : t.paid}</p>
                                  <details className="mt-3 max-w-md rounded-lg border border-slate-800 bg-slate-900/50 p-3">
                                    <summary className="cursor-pointer text-xs font-semibold text-slate-300">{t.editMetadata}</summary>
                                    <div className="mt-3 space-y-3">
                                      <button
                                        type="button"
                                        disabled={loadingAudioId === track.id}
                                        onClick={() => void listenToFullTrack(track)}
                                        className={`${buttonClass} border border-[#c8644b]/40 bg-[#c8644b]/10 text-[#e2a18e] hover:bg-[#c8644b]/20`}
                                      >
                                        {loadingAudioId === track.id
                                          ? <RefreshCw size={15} className="animate-spin" />
                                          : <Play size={15} />}
                                        {t.listenFullTrack}
                                      </button>
                                      <label className="block text-xs font-semibold text-slate-400">{t.trackTitle}
                                        <input
                                          type="text"
                                          maxLength={255}
                                          required
                                          aria-label={`${track.title} ${t.trackTitle}`}
                                          className={`${fieldClass} mt-2`}
                                          value={draft.title}
                                          onChange={(event) => updateTrackDraft(track, 'title', event.target.value)}
                                        />
                                      </label>
                                      <label className="block text-xs font-semibold text-slate-400">{t.trackDuration}
                                        <input
                                          type="number"
                                          min="1"
                                          max="86400"
                                          step="1"
                                          inputMode="numeric"
                                          aria-label={`${track.title} ${t.trackDuration}`}
                                          className={`${fieldClass} mt-2`}
                                          value={draft.duration}
                                          onChange={(event) => updateTrackDraft(track, 'duration', event.target.value)}
                                        />
                                      </label>
                                      <label className="block text-xs font-semibold text-slate-400">{t.tempo}
                                        <input
                                          type="number"
                                          min="30"
                                          max="300"
                                          step="1"
                                          inputMode="numeric"
                                          aria-label={`${track.title} ${t.tempo}`}
                                          className={`${fieldClass} mt-2`}
                                          value={draft.tempo}
                                          onChange={(event) => updateTrackDraft(track, 'tempo', event.target.value)}
                                        />
                                      </label>
                                      <fieldset>
                                        <legend className="mb-2 text-xs font-semibold text-slate-400">{t.genres}</legend>
                                        <div className="grid gap-2 sm:grid-cols-2">
                                          {trackGenres.map((genre) => (
                                            <label key={genre} className="flex items-center gap-2 rounded-md px-1 py-1 text-xs text-slate-300">
                                              <input
                                                type="checkbox"
                                                checked={(draft.genres || []).includes(genre)}
                                                onChange={(event) => updateTrackDraft(
                                                  track,
                                                  'genres',
                                                  event.target.checked
                                                    ? [...(draft.genres || []), genre]
                                                    : (draft.genres || []).filter((item) => item !== genre),
                                                )}
                                              />
                                              {genre}
                                            </label>
                                          ))}
                                        </div>
                                      </fieldset>
                                      <div className="space-y-3 border-t border-slate-700 pt-3">
                                        <p className="text-xs font-semibold text-slate-300">{t.replaceFiles}</p>
                                        <label className="block text-xs font-semibold text-slate-400">{t.replacementTrackFile}
                                          <input
                                            key={`${track.id}-full-${replacementFiles[track.id]?.version || 0}`}
                                            type="file"
                                            accept="audio/*"
                                            className="mt-2 block w-full text-xs"
                                            onChange={(event) => setReplacementFiles((current) => ({
                                              ...current,
                                              [track.id]: {
                                                ...current[track.id],
                                                track_file: event.target.files?.[0] || null,
                                              },
                                            }))}
                                          />
                                        </label>
                                        <label className="block text-xs font-semibold text-slate-400">{t.replacementPreviewFile}
                                          <input
                                            key={`${track.id}-preview-${replacementFiles[track.id]?.version || 0}`}
                                            type="file"
                                            accept="audio/*"
                                            className="mt-2 block w-full text-xs"
                                            onChange={(event) => setReplacementFiles((current) => ({
                                              ...current,
                                              [track.id]: {
                                                ...current[track.id],
                                                preview_file: event.target.files?.[0] || null,
                                              },
                                            }))}
                                          />
                                        </label>
                                        <button
                                          type="button"
                                          disabled={savingKey === `track-files-${track.id}`}
                                          onClick={() => void replaceTrackFiles(track)}
                                          className={`${buttonClass} bg-violet-600 text-white hover:bg-violet-700`}
                                        >
                                          {savingKey === `track-files-${track.id}` ? t.saving : t.save}
                                        </button>
                                      </div>
                                    </div>
                                  </details>
                                </td>
                                <td className="px-4 py-3"><select className={fieldClass} value={draft.album_id} onChange={(event) => updateTrackDraft(track, 'album_id', event.target.value)}><option value="">{t.single}</option>{albums.map((album) => <option key={album.id} value={album.id}>{album.title}</option>)}</select></td>
                                <td className="px-4 py-3"><input aria-label={`${track.title} ${t.price}`} type="number" step="0.01" min="0" disabled={track.is_free} className="w-24 rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white disabled:opacity-50" value={track.is_free ? '0' : draft.price} onChange={(event) => updateTrackDraft(track, 'price', event.target.value)} /></td>
                                <td className="px-4 py-3"><input aria-label={`${track.title} ${t.whopPlanId}`} type="text" placeholder="plan_..." disabled={track.is_free} className="w-44 rounded-lg border border-slate-700 bg-slate-900 px-2 py-2 text-sm text-white placeholder:text-slate-500 disabled:opacity-50" value={draft.whop_plan_id} onChange={(event) => updateTrackDraft(track, 'whop_plan_id', event.target.value)} /></td>
                                <td className="px-4 py-3"><div className="flex justify-end gap-2">
                                  <button type="button" disabled={savingKey === `track-${track.id}`} onClick={() => saveTrack(track)} className={`${buttonClass} bg-slate-800 text-white hover:bg-slate-700`}>{t.save}</button>
                                  <button type="button" disabled={savingKey === `track-${track.id}`} onClick={() => deleteTrack(track)} aria-label={`${track.title} ${t.track}`} className={`${buttonClass} bg-red-950 text-red-300 hover:bg-red-900`}><Trash2 size={16} /></button>
                                </div></td>
                              </tr>;
                            })}
                            {!filteredTracks.length && (
                              <tr>
                                <td colSpan="5" className="px-4 py-10 text-center text-slate-400">
                                  {tracks.length ? t.noTrackMatches : t.noTracks}
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {tab === 'settings' && (
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"><p className="text-sm text-slate-400">{t.users}</p><p className="mt-2 text-3xl font-bold">{users.length}</p></div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"><p className="text-sm text-slate-400">{t.albums}</p><p className="mt-2 text-3xl font-bold">{albums.length}</p></div>
                    <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5"><p className="text-sm text-slate-400">{t.tracks}</p><p className="mt-2 text-3xl font-bold">{tracks.length}</p></div>
                    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 md:col-span-3">
                      <h3 className="font-semibold">{t.adminAccount}</h3>
                      <p className="mt-2 text-sm text-slate-300">{user?.email}</p>
                      <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-400">
                        {t.settingsDescription}
                      </p>
                    </section>
                    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 md:col-span-3">
                      <h3 className="font-semibold">{t.webhookSetup}</h3>
                      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">{t.whopSetupInstructions}</p>
                      <p className="mt-4 max-w-3xl text-sm leading-6 text-slate-400">{t.whopPlanHint}</p>
                    </section>
                  </div>
                )}
              </>
            )}
          </div>
        </main>
      </section>
    </div>
  );
};

export default AdminDashboard;
