import React, { useEffect, useRef, useState } from 'react';
import { LogOut, LogIn, UserPlus, Music, User, Menu, LayoutGrid, ShieldCheck, Gift, Library, Info, ShoppingCart, X, Trash2, Search, Disc3 } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { TrackProvider, useTracks } from './context/TrackContext';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import AudioPlayer from './components/AudioPlayer';
import AlbumTrackList from './components/AlbumTrackList';
import AuthModal from './components/AuthModal';
import AdminDrawer from './components/AdminDrawer';
import AboutSection from './components/AboutSection';
import FreeTracksList from './components/FreeTracksList';
import ResetPassword from './components/ResetPassword';
import './index.css';
import { downloadTrackFile } from './utils/downloads';
import { getApiErrorMessage } from './utils/errors';
import useDebouncedValue from './hooks/useDebouncedValue';
import api, { resolveAssetUrl } from './api';
import WhopCheckout from './components/WhopCheckout';

const CART_STORAGE_KEY = 'djbilal_cart';
const APP_HISTORY_STATE_KEY = 'djbilalNavigation';
const RECENTLY_ADDED_COLLECTION_ID = 'recently-added';
const RECENT_TRACK_LIMIT = 12;

const getSavedNavigation = () => {
  if (typeof window === 'undefined') return null;
  return window.history.state?.[APP_HISTORY_STATE_KEY] || null;
};

const loadSavedCart = () => {
  try {
    const savedCart = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) || '[]');
    if (!Array.isArray(savedCart)) return [];
    return savedCart.filter(
      (track, index) =>
        track
        && Number.isInteger(Number(track.id))
        && Number(track.id) > 0
        && savedCart.findIndex((item) => Number(item?.id) === Number(track.id)) === index
    );
  } catch {
    return [];
  }
};

function AppContent() {
  const { lang, setLang, isRTL } = useLanguage();
  const { user, logout, loading: authLoading } = useAuth();
  const { tracks, loading: tracksLoading, error: tracksError } = useTracks();
  const savedNavigation = getSavedNavigation();
  const [currentTrack, setCurrentTrack] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [authModal, setAuthModal] = useState({ isOpen: false, mode: 'login' });
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTab, setActiveTab] = useState(savedNavigation?.activeTab || 'albums');
  const [albums, setAlbums] = useState([]);
  const [albumsError, setAlbumsError] = useState('');
  const [selectedAlbumId, setSelectedAlbumId] = useState(savedNavigation?.selectedAlbumId || null);
  const [trackSearchQuery, setTrackSearchQuery] = useState('');
  const debouncedTrackSearchQuery = useDebouncedValue(trackSearchQuery);
  const [selectedGenre, setSelectedGenre] = useState('');
  const [downloadError, setDownloadError] = useState(null);
  const [cart, setCart] = useState(loadSavedCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [guestCheckoutStarted, setGuestCheckoutStarted] = useState(false);
  const [checkoutOrder, setCheckoutOrder] = useState(null);
  const [cartLoading, setCartLoading] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [cartSyncedUserId, setCartSyncedUserId] = useState(null);
  const [cartSyncError, setCartSyncError] = useState('');
  const cartRef = useRef(cart);
  const cartUpdateQueue = useRef(Promise.resolve());
  const searchInputRef = useRef(null);
  const restoredNavigationRef = useRef(null);
  const [purchasedTracks, setPurchasedTracks] = useState([]);
  const [purchasesLoading, setPurchasesLoading] = useState(false);
  const [purchasesError, setPurchasesError] = useState('');
  const [purchasesRefreshKey, setPurchasesRefreshKey] = useState(0);
  const [whopOrderId] = useState(
    () => new URLSearchParams(window.location.search).get('whop_order') || ''
  );
  const [whopGuestToken] = useState(
    () => new URLSearchParams(window.location.search).get('guest_token') || ''
  );
  const [whopOrder, setWhopOrder] = useState(null);
  const [whopOrderLoading, setWhopOrderLoading] = useState(false);
  const [whopOrderError, setWhopOrderError] = useState('');
  const [whopOrderRefreshKey, setWhopOrderRefreshKey] = useState(0);
  const [checkoutReturnStatus] = useState(
    () => new URLSearchParams(window.location.search).get('status')
  );

  useEffect(() => {
    const snapshot = {
      activeTab,
      selectedAlbumId,
    };
    if (
      restoredNavigationRef.current
      && JSON.stringify(restoredNavigationRef.current) === JSON.stringify(snapshot)
    ) {
      restoredNavigationRef.current = null;
      return;
    }
    restoredNavigationRef.current = null;

    const currentSnapshot = window.history.state?.[APP_HISTORY_STATE_KEY];
    if (JSON.stringify(currentSnapshot) === JSON.stringify(snapshot)) return;
    window.history.pushState(
      { ...(window.history.state || {}), [APP_HISTORY_STATE_KEY]: snapshot },
      '',
      `${window.location.pathname}${window.location.search}${window.location.hash}`,
    );
  }, [
    activeTab,
    selectedAlbumId,
  ]);

  useEffect(() => {
    const restoreNavigation = (event) => {
      const snapshot = event.state?.[APP_HISTORY_STATE_KEY];
      if (!snapshot) return;
      restoredNavigationRef.current = snapshot;
      setActiveTab(snapshot.activeTab || 'albums');
      setSelectedAlbumId(snapshot.selectedAlbumId || null);
    };
    window.addEventListener('popstate', restoreNavigation);
    return () => window.removeEventListener('popstate', restoreNavigation);
  }, []);
  const t = {
    free: lang === 'ar' ? 'مجاني' : 'Free',
    signIn: lang === 'ar' ? 'تسجيل الدخول' : 'Sign In',
    signUp: lang === 'ar' ? 'إنشاء حساب' : 'Sign Up',
    searchButton: lang === 'ar' ? 'بحث' : 'Search',
    logout: lang === 'ar' ? 'تسجيل الخروج' : 'Logout',
    openAdmin: lang === 'ar' ? 'فتح لوحة الإدارة' : 'Open Admin Panel',
    aboutMe: lang === 'ar' ? 'من أنا' : 'About Me',
    home: lang === 'ar' ? 'الرئيسية' : 'Home',
    freeDownloads: lang === 'ar' ? 'تنزيلات مجانية' : 'Free Downloads',
    freeDesc: lang === 'ar' ? 'تصفح المقاطع والملفات المجانية.' : 'Browse free tracks and downloads.',
    albums: lang === 'ar' ? 'الألبومات' : 'Albums',
    albumsDesc: lang === 'ar' ? 'تصفح الألبومات واستمع إلى المقاطع داخل كل ألبوم.' : 'Browse albums and discover the tracks inside each release.',
    recentlyAdded: lang === 'ar' ? 'وصل حديثًا' : 'New Arrivals',
    recentlyAddedNote: lang === 'ar'
      ? 'أحدث المقاطع في المتجر، وتُحدَّث تلقائيًا.'
      : 'The latest tracks in the store, updated automatically.',
    viewRecentlyAdded: (count) => lang === 'ar'
      ? `عرض جميع المقاطع (${count})`
      : `View all ${count} tracks`,
    albumTracks: lang === 'ar' ? 'مقاطع الألبوم' : 'Album tracks',
    backToAlbums: lang === 'ar' ? 'العودة إلى الألبومات' : 'Back to albums',
    noAlbums: lang === 'ar' ? 'لا توجد ألبومات بعد.' : 'No albums available yet.',
    noAlbumTracks: lang === 'ar' ? 'لا توجد مقاطع في هذا الألبوم بعد.' : 'This album has no tracks yet.',
    albumsLoadFailed: lang === 'ar' ? 'تعذر تحميل الألبومات.' : 'Could not load albums.',
    searchTracks: lang === 'ar' ? 'بحث...' : 'Search...',
    browseGenres: lang === 'ar' ? 'تصفح حسب النوع الموسيقي' : 'Browse by genre',
    clearFilters: lang === 'ar' ? 'مسح البحث والتصفية' : 'Clear search and filters',
    trackResults: lang === 'ar' ? 'نتائج المقاطع' : 'Track results',
    tracksFound: lang === 'ar' ? 'مقاطع' : 'tracks',
    noTrackResults: lang === 'ar' ? 'لم يتم العثور على مقاطع تطابق بحثك.' : 'No tracks match your search.',
    searchByGenre: lang === 'ar' ? 'عرض المقاطع حسب النوع' : 'View tracks in this genre',
    allTracks: lang === 'ar' ? 'كل المقاطع' : 'All tracks',
    previewMissing: lang === 'ar' ? 'ملف المعاينة غير متوفر لهذا التراك.' : 'Preview file is missing for this track.',
    fileMissing: lang === 'ar' ? 'الملف غير موجود. يرجى إعادة رفع التراك.' : 'File not found. Please upload the track again.',
    downloadFailed: lang === 'ar' ? 'فشل التنزيل.' : 'Download failed.',
    privacy: lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy Policy',
    terms: lang === 'ar' ? 'شروط الاستخدام' : 'Terms of Service',
    refund: lang === 'ar' ? 'سياسة الاسترجاع' : 'Refund Policy',
    contact: lang === 'ar' ? 'اتصل بنا' : 'Contact Us',
    cart: lang === 'ar' ? 'السلة' : 'Cart',
    addToCart: lang === 'ar' ? 'أضف إلى السلة' : 'Add to cart',
    inCart: lang === 'ar' ? 'أُضيف إلى السلة' : 'In cart',
    unavailable: lang === 'ar' ? 'غير متاح بعد' : 'Not available yet',
    remove: lang === 'ar' ? 'إزالة' : 'Remove',
    emptyCart: lang === 'ar' ? 'سلتك فارغة.' : 'Your cart is empty.',
    cartTotal: lang === 'ar' ? 'الإجمالي' : 'Total',
    checkout: lang === 'ar' ? 'المتابعة للدفع' : 'Continue to checkout',
    checkoutAsGuest: lang === 'ar' ? 'الشراء كضيف' : 'Buy as guest',
    close: lang === 'ar' ? 'إغلاق' : 'Close',
    signInToCheckout: lang === 'ar' ? 'سجّل الدخول للمتابعة إلى الدفع.' : 'Sign in to continue to checkout.',
    guestEmail: lang === 'ar' ? 'البريد الإلكتروني لاستلام رابط التنزيل' : 'Email for your download link',
    guestEmailRequired: lang === 'ar' ? 'أدخل بريدك الإلكتروني للمتابعة.' : 'Enter your email to continue.',
    guestEmailHelp: lang === 'ar' ? 'سنرسل رابط التنزيل إلى هذا البريد بعد تأكيد الدفع.' : 'We will email your download link after payment is confirmed.',
    checkoutStartFailed: lang === 'ar' ? 'تعذر بدء الدفع.' : 'Could not start checkout.',
    creatingCheckout: lang === 'ar' ? 'جارٍ تجهيز الدفع...' : 'Preparing checkout...',
    orderTitle: lang === 'ar' ? 'حالة الطلب' : 'Order status',
    orderLoading: lang === 'ar' ? 'جارٍ التحقق من طلبك...' : 'Checking your order...',
    orderProcessing: lang === 'ar'
      ? 'لم يتم تأكيد الدفع بعد. ستظهر الملفات هنا بعد التحقق.'
      : 'Payment is not confirmed yet. Your tracks will appear here after verification.',
    deliveryProcessing: lang === 'ar'
      ? 'تم تأكيد الدفع، ويجري تجهيز الملفات.'
      : 'Payment is confirmed. Your downloads are being prepared.',
    orderConfirmed: lang === 'ar' ? 'تم تأكيد طلبك. يمكنك تنزيل المقاطع أدناه.' : 'Your order is confirmed. Download your tracks below.',
    orderFailed: lang === 'ar' ? 'لم يتم تأكيد الدفع لهذا الطلب.' : 'Payment was not confirmed for this order.',
    checkoutCancelled: lang === 'ar' ? 'تم إلغاء الدفع أو لم يكتمل.' : 'Checkout was canceled or not completed.',
    orderSignIn: lang === 'ar' ? 'سجّل الدخول لعرض حالة طلبك وتنزيلاتك.' : 'Sign in to view your order status and downloads.',
    orderLoadFailed: lang === 'ar' ? 'تعذر تحميل حالة الطلب.' : 'Could not load the order status.',
    checkOrder: lang === 'ar' ? 'تحقق مجددًا' : 'Check again',
    orderTracks: lang === 'ar' ? 'المقاطع المشتراة' : 'Purchased tracks',
    downloadTrack: lang === 'ar' ? 'تنزيل' : 'Download',
    purchases: lang === 'ar' ? 'المشتريات' : 'Purchased',
    purchasesDescription: lang === 'ar' ? 'المقاطع التي اشتريتها من حسابك.' : 'Tracks you have purchased with this account.',
    noPurchases: lang === 'ar' ? 'لا توجد مشتريات بعد.' : 'You have no purchases yet.',
    signInToPurchases: lang === 'ar' ? 'سجّل الدخول لعرض المقاطع التي اشتريتها.' : 'Sign in to view the tracks you have purchased.',
    purchasesLoadFailed: lang === 'ar' ? 'تعذر تحميل مشترياتك.' : 'Could not load your purchases.',
    cartSyncFailed: lang === 'ar' ? 'تعذر مزامنة السلة مع حسابك. ستبقى محفوظة على هذا الجهاز.' : 'Could not sync your cart with your account. It is still saved on this device.',
    cartStorageFailed: lang === 'ar' ? 'تعذر حفظ السلة على هذا الجهاز.' : 'Could not save your cart on this device.',
    promoStrip: lang === 'ar'
      ? 'عرض تجريبي • عرض ترويجي 10% • تفاصيل الحملة قريبًا'
      : 'PROMO PREVIEW • 10% PROMO • CAMPAIGN DETAILS COMING SOON',
  };

  const isAdmin = user?.is_admin === true;
  const loading = authLoading || tracksLoading;
  const cartTotal = cart.reduce((total, track) => total + Number(track.price || 0), 0);
  const normalizedTrackSearch = debouncedTrackSearchQuery
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .trim();
  const availableGenres = [...new Set(
    tracks.flatMap((track) => Array.isArray(track.genres) ? track.genres : [])
  )].sort((first, second) => first.localeCompare(second));
  const filteredTracks = tracks.filter((track) => {
    const genres = Array.isArray(track.genres) ? track.genres : [];
    if (selectedGenre && !genres.includes(selectedGenre)) return false;
    if (!normalizedTrackSearch) return true;
    const searchableText = [track.title, track.artist, ...genres]
      .filter(Boolean)
      .join(' ')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLocaleLowerCase();
    return searchableText.includes(normalizedTrackSearch);
  });
  const recentTracks = [...tracks]
    .sort((left, right) => (
      Date.parse(right.created_at) - Date.parse(left.created_at)
      || right.id - left.id
    ))
    .slice(0, RECENT_TRACK_LIMIT);
  const hasTrackFilters = Boolean(normalizedTrackSearch || selectedGenre);
  const genreCounts = tracks.reduce((counts, track) => {
    (Array.isArray(track.genres) ? track.genres : []).forEach((genre) => {
      counts[genre] = (counts[genre] || 0) + 1;
    });
    return counts;
  }, {});
  cartRef.current = cart;
  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      setCartSyncError(t.cartStorageFailed);
    }
  }, [cart, lang]);
  useEffect(() => {
    if (authLoading || tracksLoading || tracksError) return undefined;
    if (!user) {
      setCartSyncedUserId(null);
      return undefined;
    }

    let cancelled = false;
    setCartSyncedUserId(null);
    api.get('/api/v1/cart')
      .then(async ({ data }) => {
        const tracksById = new Map(tracks.map((track) => [track.id, track]));
        const desiredIds = [...new Set([
          ...(Array.isArray(data.track_ids) ? data.track_ids : []),
          ...cartRef.current.map((track) => Number(track.id)),
        ])].filter((id) => {
          const track = tracksById.get(id);
          return track && !track.is_free && track.whop_plan_id;
        });
        const response = await api.put('/api/v1/cart', { track_ids: desiredIds });
        if (cancelled) return;
        setCart(
          response.data.track_ids
            .map((id) => tracksById.get(id))
            .filter(Boolean)
        );
        setCartSyncError('');
        setCartSyncedUserId(user.id);
      })
      .catch((error) => {
        if (cancelled) return;
        setCartSyncError(getApiErrorMessage(error, t.cartSyncFailed));
        setCartSyncedUserId(user.id);
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id, authLoading, tracksLoading, tracksError, tracks]);
  useEffect(() => {
    if (!user || cartSyncedUserId !== user.id) return undefined;
    let cancelled = false;
    cartUpdateQueue.current = cartUpdateQueue.current
      .catch(() => {})
      .then(async () => {
        if (cancelled) return;
        const trackIds = cartRef.current.map((track) => Number(track.id));
        const response = await api.put('/api/v1/cart', { track_ids: trackIds });
        if (cancelled) return;
        const tracksById = new Map(tracks.map((track) => [track.id, track]));
        setCart((current) => {
          const currentIds = current.map((track) => track.id);
          const savedIds = response.data.track_ids;
          if (currentIds.length === savedIds.length && currentIds.every((id, index) => id === savedIds[index])) {
            return current;
          }
          return savedIds.map((id) => tracksById.get(id)).filter(Boolean);
        });
        setCartSyncError('');
      })
      .catch((error) => {
        if (!cancelled) {
          setCartSyncError(getApiErrorMessage(error, t.cartSyncFailed));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [cart, cartSyncedUserId, user?.id, tracks]);
  useEffect(() => {
    if (!user) {
      setPurchasedTracks([]);
      return undefined;
    }
    let cancelled = false;
    setPurchasesLoading(true);
    setPurchasesError('');
    api.get('/api/v1/purchases')
      .then(({ data }) => {
        if (!cancelled) setPurchasedTracks(data);
      })
      .catch((error) => {
        if (!cancelled) setPurchasesError(getApiErrorMessage(error, t.purchasesLoadFailed));
      })
      .finally(() => {
        if (!cancelled) setPurchasesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id, purchasesRefreshKey, lang]);
  useEffect(() => {
    if (whopOrder?.status === 'success') {
      setPurchasesRefreshKey((key) => key + 1);
      setCart((current) => current.filter(
        (track) => !whopOrder.items.some((purchased) => purchased.id === track.id)
      ));
    }
  }, [whopOrder?.status]);
  useEffect(() => {
    if (!whopOrderId || authLoading || (!user && !whopGuestToken)) return undefined;
    let cancelled = false;
    let timeoutId;
    let attempts = 0;
    setWhopOrder(null);
    setWhopOrderError('');

    const fetchOrder = async () => {
      setWhopOrderLoading(true);
      try {
        const orderPath = whopGuestToken
          ? `/api/v1/whop/guest/orders/${encodeURIComponent(String(whopOrderId))}`
          : `/api/v1/whop/orders/${encodeURIComponent(String(whopOrderId))}`;
        const response = await api.get(
          orderPath,
          whopGuestToken ? { params: { token: whopGuestToken } } : undefined
        );
        if (cancelled) return;
        setWhopOrder(response.data);
        setWhopOrderError('');
        if (
          ['pending', 'paid_pending_delivery'].includes(response.data.status)
          && attempts < 5
        ) {
          attempts += 1;
          timeoutId = window.setTimeout(fetchOrder, 2000);
        }
      } catch (error) {
        if (!cancelled) {
          setWhopOrderError(getApiErrorMessage(error, t.orderLoadFailed));
        }
      } finally {
        if (!cancelled) setWhopOrderLoading(false);
      }
    };

    void fetchOrder();
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [whopOrderId, whopGuestToken, user?.id, authLoading, whopOrderRefreshKey, lang]);
  useEffect(() => {
    let cancelled = false;
    api.get('/albums')
      .then((response) => {
        if (!cancelled) setAlbums(response.data);
      })
      .catch((error) => {
        if (!cancelled) {
          setAlbumsError(getApiErrorMessage(error, t.albumsLoadFailed));
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);
  const addTrackToCart = (track) => {
    if (!track.whop_plan_id) {
      setDownloadError(t.unavailable);
      return;
    }
    setDownloadError(null);
    setCart((current) => current.some((item) => item.id === track.id) ? current : [...current, track]);
  };
  const beginCheckout = async () => {
    if (!user && !guestEmail.trim()) {
      setCheckoutError(t.guestEmailRequired);
      return;
    }
    const emailInput = document.getElementById('guest-checkout-email');
    if (!user && emailInput && !emailInput.reportValidity()) return;
    setCartLoading(true);
    setCheckoutError('');
    try {
      const response = await api.post(
        user ? '/api/v1/whop/orders' : '/api/v1/whop/guest/orders',
        {
          track_ids: cart.map((track) => track.id),
          ...(!user ? { email: guestEmail.trim() } : {}),
        }
      );
      setCheckoutOrder(response.data);
    } catch (error) {
      setCheckoutError(getApiErrorMessage(error, t.checkoutStartFailed));
    } finally {
      setCartLoading(false);
    }
  };

  const handlePlayPreview = (track) => {
    if (!track?.preview_url) {
      setDownloadError(t.previewMissing);
      return;
    }
    setDownloadError(null);
    setCurrentTrack(track);
    setIsPlaying(true);
  };

  const handleDownloadTrack = async (track) => {
    try {
      setDownloadError(null);

      if (!track.is_free && !user && !whopGuestToken) {
        setAuthModal({ isOpen: true, mode: 'login' });
        return;
      }

      await downloadTrackFile({
        id: track.id,
        isFree: track.is_free,
        title: track.title,
        artist: track.artist,
        guestOrderId: track.guestOrderId || (whopGuestToken ? whopOrderId : undefined),
        guestAccessToken: track.guestAccessToken || whopGuestToken || undefined,
      });
    } catch (err) {
      setDownloadError(getApiErrorMessage(err, t.downloadFailed));
    }
  };

  const renderFilteredTrackList = () => {
    if (filteredTracks.length === 0) {
      return (
        <div className="rounded-xl border border-white/[0.08] bg-[#1d2023] p-8 text-center text-slate-400">
          {t.noTrackResults}
        </div>
      );
    }

    return (
      <AlbumTrackList
        tracks={filteredTracks}
        onPlay={handlePlayPreview}
        onDownload={handleDownloadTrack}
        onBuyTrack={addTrackToCart}
        inCart={(trackId) => cart.some((item) => item.id === trackId)}
        onGenreSelect={(genre) => {
          setSelectedAlbumId(null);
          setTrackSearchQuery('');
          setSelectedGenre(genre);
          setActiveTab('albums');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    );
  };

  const handleLogout = () => {
    logout();
    setIsPlaying(false);
    setCurrentTrack(null);
    setDownloadError(null);
    setMenuOpen(false);
  };

  return (
    <div className={`store-shell text-[#f3f0e9] ${isRTL ? 'text-right' : ''}`}>
      <div className="promo-strip" role="status" aria-label={t.promoStrip}>
        <div className="promo-strip__track">
          <span>{t.promoStrip}</span>
        </div>
      </div>
      {/* Header */}
      <header className="store-header sticky top-0 z-40 border-b border-violet-300/10">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-3 sm:px-6 sm:py-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="shrink-0 rounded-lg border border-[#41464b] p-1.5 text-[#c5c7c8] hover:bg-[#303438] hover:text-white sm:p-2"
              aria-label={lang === 'ar' ? 'فتح القائمة' : 'Open menu'}
            >
              <Menu size={18} />
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedAlbumId(null);
                setTrackSearchQuery('');
                setSelectedGenre('');
                setActiveTab('albums');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-start"
              aria-label={t.home}
            >
              <h1 className="whitespace-nowrap text-sm font-bold text-[#f3f0e9] sm:text-2xl">
                <span className="sm:hidden">DJ Bilal</span>
                <span className="hidden sm:inline">DJ Bilal Music Store</span>
              </h1>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1 sm:gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectedAlbumId(null);
                setActiveTab('albums');
                window.requestAnimationFrame(() => {
                  searchInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  searchInputRef.current?.focus({ preventScroll: true });
                });
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#24211e] p-1.5 text-sm font-semibold text-slate-200 hover:bg-[#302a25] sm:p-2 sm:px-3"
              aria-label={t.searchButton}
              title={t.searchButton}
            >
              <Search size={18} />
              <span className="hidden sm:inline">{t.searchButton}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCheckoutError('');
                setCartOpen(true);
              }}
              className="relative inline-flex items-center gap-2 rounded-lg border border-white/10 bg-[#24211e] px-1.5 py-1.5 text-sm font-semibold text-slate-200 hover:bg-[#302a25] sm:px-3 sm:py-2"
              aria-label={`${t.cart} (${cart.length})`}
            >
              <ShoppingCart size={18} />
              <span className="hidden sm:inline">{t.cart}</span>
              {cart.length > 0 && <span className="rounded-full bg-violet-600 px-2 py-0.5 text-xs text-white">{cart.length}</span>}
            </button>
            <div className="flex items-center rounded-lg border border-white/10 bg-[#24211e] p-1 text-xs shadow-inner">
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-label={lang === 'ar' ? 'الإنجليزية' : 'English'}
                aria-pressed={lang === 'en'}
                className={`rounded px-1 py-1 font-semibold sm:px-2 ${lang === 'en' ? 'bg-violet-600 text-white' : 'text-slate-300'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => setLang('ar')}
                aria-label={lang === 'ar' ? 'العربية' : 'Arabic'}
                aria-pressed={lang === 'ar'}
                className={`rounded px-1 py-1 font-semibold sm:px-2 ${lang === 'ar' ? 'bg-violet-600 text-white' : 'text-slate-300'}`}
              >
                AR
              </button>
            </div>
            {user ? (
              <>
                <div className="hidden md:flex items-center gap-2 text-slate-300">
                  <User size={18} className="text-violet-300" />
                  <span>{user.email}</span>
                  {isAdmin && (
                    <span className="rounded-full bg-violet-500/15 px-2 py-0.5 text-xs font-semibold text-violet-300">
                      <span className="inline-flex items-center gap-1"><ShieldCheck size={12} /> Admin</span>
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label={t.logout}
                  className="flex items-center gap-2 rounded-lg bg-red-600 px-1.5 py-1.5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-red-700 sm:px-4 sm:py-2 sm:text-base"
                >
                  <LogOut size={18} />
                  <span className="hidden sm:inline">{t.logout}</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setAuthModal({ isOpen: true, mode: 'login' })}
                  aria-label={t.signIn}
                  className="flex items-center gap-1 rounded-lg bg-[#383c40] px-1.5 py-1.5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-[#484d52] sm:gap-2 sm:px-4 sm:py-2 sm:text-base"
                >
                  <LogIn size={18} />
                  <span className="hidden sm:inline">{t.signIn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAuthModal({ isOpen: true, mode: 'register' })}
                  aria-label={t.signUp}
                  className="flex items-center gap-1 rounded-lg bg-violet-600 px-1.5 py-1.5 text-sm font-semibold text-white transition-colors duration-200 hover:bg-violet-700 sm:gap-2 sm:px-4 sm:py-2 sm:text-base"
                >
                  <UserPlus size={18} />
                  <span className="hidden sm:inline">{t.signUp}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {downloadError && (
          <div className="mb-6 rounded-lg border border-red-500 bg-red-600/20 px-4 py-3 text-sm text-red-200">
            {downloadError}
          </div>
        )}
        {whopOrderId && (
          <section className="mb-6 rounded-xl border border-[#41464b] bg-[#222529] p-4 sm:p-5" aria-live="polite">
            <h2 className="font-semibold text-white">{t.orderTitle}</h2>
            {authLoading || (whopOrderLoading && !whopOrder) ? (
              <p className="mt-2 text-sm text-slate-300">{t.orderLoading}</p>
            ) : !user && !whopGuestToken ? (
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <p className="text-sm text-slate-300">{t.orderSignIn}</p>
                <button
                  type="button"
                  onClick={() => setAuthModal({ isOpen: true, mode: 'login' })}
                  className="rounded-lg bg-violet-700 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-600"
                >
                  {t.signIn}
                </button>
              </div>
            ) : whopOrderError ? (
              <p className="mt-2 text-sm text-red-300">{whopOrderError}</p>
            ) : whopOrder ? (
              <>
                <p className={`mt-2 text-sm ${whopOrder.status === 'success' ? 'text-emerald-300' : whopOrder.status === 'failed' ? 'text-red-300' : 'text-amber-200'}`}>
                  {whopOrder.status === 'success'
                    ? t.orderConfirmed
                    : whopOrder.status === 'failed'
                      ? (['failed', 'canceled'].includes(checkoutReturnStatus) ? t.checkoutCancelled : t.orderFailed)
                      : whopOrder.status === 'paid_pending_delivery'
                        ? t.deliveryProcessing
                        : (['failed', 'canceled'].includes(checkoutReturnStatus) ? t.checkoutCancelled : t.orderProcessing)}
                </p>
                {whopOrder.status === 'success' && whopOrder.items.length > 0 && (
                  <ul className="mt-4 divide-y divide-white/10">
                    {whopOrder.items.map((track) => (
                      <li key={track.id} className="flex items-center justify-between gap-4 py-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-white">{track.title}</p>
                          <p className="text-sm text-slate-400">{track.artist}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadTrack({
                            ...track,
                            is_free: false,
                            guestOrderId: whopGuestToken ? whopOrderId : undefined,
                            guestAccessToken: whopGuestToken || undefined,
                          })}
                          className="shrink-0 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-600"
                        >
                          {t.downloadTrack}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {whopOrder.status !== 'success' && whopOrder.status !== 'failed' && (
                  <button
                    type="button"
                    onClick={() => setWhopOrderRefreshKey((key) => key + 1)}
                    disabled={whopOrderLoading}
                    className="mt-3 rounded-lg border border-[#555b60] px-3 py-2 text-sm font-semibold text-slate-200 hover:bg-white/5 disabled:opacity-60"
                  >
                    {whopOrderLoading ? t.orderLoading : t.checkOrder}
                  </button>
                )}
              </>
            ) : null}
          </section>
        )}

        <div className="mb-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
               setActiveTab('albums');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
             className="inline-flex items-center gap-2 rounded-lg border border-[#41464b] bg-[#222529] px-3 py-2 text-sm font-semibold text-[#d4d2cc]"
          >
            <LayoutGrid size={15} />
            {t.home}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('about')}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold ${
              activeTab === 'about'
                ? 'border-violet-500 bg-violet-500/15 text-violet-200'
                : 'border-[#41464b] bg-[#222529] text-[#c5c7c8] hover:bg-[#303438]'
            }`}
          >
            <Info size={15} />
            {t.aboutMe}
          </button>
        </div>

        {/* Tab Navigation */}
        <nav aria-label={lang === 'ar' ? 'التنقل الرئيسي' : 'Main navigation'} className="mb-8 flex max-w-full items-center gap-1 overflow-x-auto rounded-xl border border-white/[0.07] bg-[#222321] p-1.5">
          {[
             { id: 'albums', label: t.albums, icon: <Library size={15} /> },
             { id: 'free', label: t.free, icon: <Gift size={15} /> },
             ...(user ? [{ id: 'purchases', label: t.purchases, icon: <Music size={15} /> }] : []),
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              aria-pressed={activeTab === tab.id}
              onClick={() => {
                setActiveTab(tab.id);
              }}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3 sm:px-4 py-2 text-sm font-semibold transition-all duration-200 ${
                activeTab === tab.id
                  ? 'bg-violet-600 text-white ring-1 ring-white/10'
                  : 'text-[#c5c0b9] hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </nav>

        {activeTab !== 'about' && (
          <section className="mb-7 rounded-2xl border border-white/[0.08] bg-[#1c1e1c] p-4 shadow-[0_12px_30px_rgba(0,0,0,0.16)] sm:p-5">
            <label className="relative block">
              <Search
                size={18}
                aria-hidden="true"
                className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 ${isRTL ? 'right-4' : 'left-4'}`}
              />
              <input
                ref={searchInputRef}
                type="search"
                value={trackSearchQuery}
                onChange={(event) => {
                  setTrackSearchQuery(event.target.value);
                  setSelectedAlbumId(null);
                  setActiveTab('albums');
                }}
                placeholder={t.searchTracks}
                aria-label={t.searchTracks}
                className={`w-full rounded-xl border border-white/10 bg-[#111311] py-3 text-sm text-white placeholder:text-slate-500 focus:border-[#c8644b]/70 focus:outline-none focus:ring-2 focus:ring-[#c8644b]/20 ${isRTL ? 'pr-11 pl-11 text-right' : 'pl-11 pr-11'}`}
              />
              {trackSearchQuery && (
                <button
                  type="button"
                  onClick={() => setTrackSearchQuery('')}
                  aria-label={t.clearFilters}
                  className={`absolute top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-white/10 hover:text-white ${isRTL ? 'left-3' : 'right-3'}`}
                >
                  <X size={16} />
                </button>
              )}
            </label>
            {availableGenres.length > 0 && (
              <div className="mt-4">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-400">{t.browseGenres}</p>
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {availableGenres.map((genre) => (
                    <button
                      key={genre}
                      type="button"
                      aria-pressed={selectedGenre === genre}
                      aria-label={`${t.searchByGenre}: ${genre} (${genreCounts[genre]})`}
                      onClick={() => {
                        setSelectedGenre((current) => current === genre ? '' : genre);
                        setSelectedAlbumId(null);
                        setActiveTab('albums');
                      }}
                      className={`inline-flex shrink-0 items-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b] ${
                        selectedGenre === genre
                          ? 'border-[#c8644b]/60 bg-[#c8644b]/15 text-[#f0b09d]'
                          : 'border-white/[0.08] bg-white/[0.03] text-slate-300 hover:border-white/20 hover:bg-white/[0.07]'
                      }`}
                    >
                      {genre}
                      <span className="rounded-full bg-black/25 px-1.5 py-0.5 text-[10px] text-slate-400">
                        {genreCounts[genre]}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {loading ? (
          <div className="flex justify-center items-center h-96">
            <div className="animate-spin">
              <Music size={48} className="text-violet-300" />
            </div>
          </div>
        ) : tracksError ? (
          <div className="bg-red-600/20 border border-red-500 text-red-200 p-4 rounded-lg">
            {tracksError}
          </div>
        ) : (
          <>
            {isAdmin && activeTab !== 'about' && (
              <section className="mb-8 flex justify-end">
                <button
                  type="button"
                  onClick={() => setMenuOpen(true)}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-3 font-semibold text-white hover:bg-violet-700"
                >
                  <ShieldCheck size={16} />
                  {t.openAdmin}
                </button>
              </section>
            )}

            {activeTab === 'albums' && (
              <section className="pb-32">
                {!selectedAlbumId && !hasTrackFilters && recentTracks.length > 0 && (
                  <section
                    className="mb-8 overflow-hidden rounded-2xl border border-[#41423c] bg-[#1c1e1c]"
                    dir={isRTL ? 'rtl' : 'ltr'}
                  >
                    <div className="flex flex-col gap-4 border-b border-white/[0.08] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                      <div>
                        <h2 className="text-xl font-bold text-[#f3f0e9] sm:text-2xl">
                          {t.recentlyAdded}
                        </h2>
                        <p className="mt-1 text-sm text-slate-400">
                          {t.recentlyAddedNote}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedAlbumId(RECENTLY_ADDED_COLLECTION_ID)}
                        className="inline-flex shrink-0 items-center justify-center rounded-lg border border-[#c8644b]/40 bg-[#c8644b]/10 px-4 py-2.5 text-sm font-semibold text-[#e2a18e] transition-colors hover:bg-[#c8644b]/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#c8644b]"
                      >
                        {t.viewRecentlyAdded(recentTracks.length)}
                      </button>
                    </div>
                    <div className="grid gap-2 p-3 sm:grid-cols-2 sm:p-4 lg:grid-cols-3">
                      {recentTracks.slice(0, 3).map((track, index) => (
                        <div
                          key={track.id}
                          className="flex min-w-0 items-center gap-3 rounded-xl border border-white/[0.06] bg-[#171916] p-3"
                        >
                          <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#292c28] text-[#c87962]">
                            {track.cover_image_url ? (
                              <img
                                src={resolveAssetUrl(track.cover_image_url)}
                                alt=""
                                className="h-full w-full object-cover"
                                loading="lazy"
                                decoding="async"
                              />
                            ) : (
                              <Music size={20} strokeWidth={1.5} aria-hidden="true" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-[#f3f0e9]">
                              <bdi dir="auto">{track.title}</bdi>
                            </span>
                            <span className="mt-0.5 block truncate text-xs text-slate-400">
                              <bdi dir="auto">{track.artist}</bdi>
                            </span>
                          </span>
                          <span className="text-xs tabular-nums text-slate-500">
                            {String(index + 1).padStart(2, '0')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
                {selectedAlbumId ? (() => {
                  const isRecentlyAddedCollection = selectedAlbumId === RECENTLY_ADDED_COLLECTION_ID;
                  const album = isRecentlyAddedCollection
                    ? {
                      title: t.recentlyAdded,
                      cover_image_url: recentTracks[0]?.cover_image_url,
                    }
                    : albums.find((item) => item.id === selectedAlbumId);
                  const albumTracks = isRecentlyAddedCollection
                    ? recentTracks
                    : tracks.filter((track) => track.album_id === selectedAlbumId);
                  return (
                    <>
                      <button
                        type="button"
                        onClick={() => setSelectedAlbumId(null)}
                         className="mb-5 rounded-lg border border-[#41464b] px-4 py-2 text-sm text-slate-200 hover:bg-[#303438]"
                      >
                        {t.backToAlbums}
                      </button>
                      <div className="mb-6 flex items-center gap-5">
                        {album?.cover_image_url && (
                          <img
                            src={resolveAssetUrl(album.cover_image_url)}
                            alt={`${album.title} cover`}
                            className="h-24 w-24 rounded-xl object-cover"
                            loading="lazy"
                            decoding="async"
                          />
                        )}
                        <div>
                            <p className="text-sm font-semibold text-violet-300">{t.albumTracks}</p>
                          <h2 className="mt-1 text-2xl font-bold text-white">{album?.title}</h2>
                          {album?.release_date && (
                            <p className="mt-1 text-sm text-slate-400">
                              {new Date(album.release_date).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')}
                            </p>
                          )}
                        </div>
                      </div>
                      {hasTrackFilters ? (
                        renderFilteredTrackList()
                      ) : albumTracks.length === 0 ? (
                        <div className="rounded-xl border border-white/[0.08] bg-[#1d2023] p-8 text-center text-slate-400">
                          {t.noAlbumTracks}
                        </div>
                      ) : (
                        <AlbumTrackList
                          tracks={albumTracks}
                          onPlay={handlePlayPreview}
                          onDownload={handleDownloadTrack}
                          onBuyTrack={addTrackToCart}
                          inCart={(trackId) => cart.some((item) => item.id === trackId)}
                          onGenreSelect={(genre) => {
                            setSelectedAlbumId(null);
                            setTrackSearchQuery('');
                            setSelectedGenre(genre);
                            setActiveTab('albums');
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        />
                      )}
                    </>
                  );
                })() : (
                  <>
                    <div className="store-section-heading mb-7 px-6 py-6 sm:px-8 sm:py-7">
                      <p className="mb-2 inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-violet-300">
                        <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
                        DJ Bilal Music
                      </p>
                      <h2 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl">{t.albums}</h2>
                      <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300/80 sm:text-base">{t.albumsDesc}</p>
                    </div>
                    {hasTrackFilters ? (
                      <section aria-live="polite">
                        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-xl font-bold text-white">{selectedGenre || t.trackResults}</h3>
                            <p className="mt-1 text-sm text-slate-400">
                              {filteredTracks.length} {t.tracksFound}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setTrackSearchQuery('');
                              setSelectedGenre('');
                            }}
                            className="rounded-lg border border-white/10 px-3 py-2 text-sm font-medium text-slate-300 transition-colors hover:bg-white/[0.06] hover:text-white"
                          >
                            {t.clearFilters}
                          </button>
                        </div>
                        {renderFilteredTrackList()}
                      </section>
                    ) : albumsError ? (
                      <div className="rounded-lg border border-red-500 bg-red-600/20 p-4 text-red-200">
                        {albumsError}
                      </div>
                    ) : albums.length || recentTracks.length ? (
                      <div className="album-grid grid justify-items-center gap-5 pb-32 xl:gap-6">
                        {albums.map((album) => {
                          const albumTrackCount = tracks.filter((track) => track.album_id === album.id).length;
                          return (
                            <button
                              key={album.id}
                              type="button"
                              onClick={() => setSelectedAlbumId(album.id)}
                              className="album-card group w-full overflow-hidden rounded-2xl border border-white/[0.08] text-start transition-colors duration-200 hover:border-violet-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
                            >
                              <div className="relative aspect-square overflow-hidden">
                                {album.cover_image_url ? (
                                  <img
                                    src={resolveAssetUrl(album.cover_image_url)}
                                    alt={`${album.title} cover`}
                                    className="h-full w-full object-cover"
                                    loading="lazy"
                                    decoding="async"
                                  />
                                ) : (
                                  <div className="album-cover-placeholder flex h-full w-full items-center justify-center">
                                    <Disc3 size={58} strokeWidth={1.2} className="text-[#c87962]" aria-hidden="true" />
                                  </div>
                                )}
                                <div className={`absolute bottom-3 ${isRTL ? 'right-3' : 'left-3'} inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-[#171614]/90 px-3 py-1 text-xs font-semibold text-white/90`}>
                                  <Music size={12} className="text-violet-200" />
                                  {albumTrackCount} {t.albumTracks}
                                </div>
                              </div>
                              <div className="p-4 sm:p-5">
                                <h3 className="truncate text-lg font-bold text-white transition-colors group-hover:text-violet-200">{album.title}</h3>
                                <p className="mt-1.5 text-sm text-slate-400">
                                  {album.release_date
                                    ? new Date(album.release_date).toLocaleDateString(lang === 'ar' ? 'ar' : 'en')
                                    : t.albums}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-slate-300">
                        {t.noAlbums}
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* Free tab */}
            {activeTab === 'free' && (
              <section>
                <div className="mb-6">
                  <p className="mb-1 inline-flex items-center gap-2 rounded-full bg-violet-500/15 px-3 py-1 text-xs font-semibold text-violet-300">
                    <Gift size={12} />
                    {t.free}
                  </p>
                  <h2 className="mt-2 text-2xl font-bold text-white">{t.freeDownloads}</h2>
                  <p className="text-slate-400 mt-1 text-sm max-w-xl">
                    {t.freeDesc}
                  </p>
                </div>
                <FreeTracksList tracks={tracks} onPlay={handlePlayPreview} />
              </section>
            )}

            {activeTab === 'purchases' && (
              <section className="pb-32">
                <div className="mb-6">
                  <p className="mb-1 inline-flex items-center gap-2 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300">
                    <Music size={12} />
                    {t.purchases}
                  </p>
                  <h2 className="mt-2 text-2xl font-bold text-white">{t.purchases}</h2>
                  <p className="mt-1 max-w-xl text-sm text-slate-400">{t.purchasesDescription}</p>
                </div>
                {!user ? (
                  <div className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-slate-300">
                    <p>{t.signInToPurchases}</p>
                    <button
                      type="button"
                      onClick={() => setAuthModal({ isOpen: true, mode: 'login' })}
                      className="mt-4 rounded-lg bg-violet-700 px-4 py-2 font-semibold text-white hover:bg-violet-600"
                    >
                      {t.signIn}
                    </button>
                  </div>
                ) : purchasesLoading ? (
                  <p className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-slate-300">{t.orderLoading}</p>
                ) : purchasesError ? (
                  <p className="rounded-2xl border border-red-800 bg-red-950/40 p-8 text-center text-red-200">{purchasesError}</p>
                ) : purchasedTracks.length === 0 ? (
                  <p className="rounded-2xl border border-slate-800 bg-slate-900 p-8 text-center text-slate-300">{t.noPurchases}</p>
                ) : (
                  <ul className="divide-y divide-white/10 rounded-2xl border border-white/10 bg-[#222529] px-4">
                    {purchasedTracks.map((track) => (
                      <li key={track.id} className="flex items-center justify-between gap-4 py-4">
                        <div className="flex min-w-0 items-center gap-3">
                          {track.cover_image_url ? (
                            <img
                              src={resolveAssetUrl(track.cover_image_url)}
                              alt=""
                              className="h-12 w-12 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-white/5 text-slate-400">
                              <Music size={18} />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-white">{track.title}</p>
                            <p className="truncate text-sm text-slate-400">{track.artist}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDownloadTrack({ ...track, is_free: false })}
                          className="shrink-0 rounded-lg bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-600"
                        >
                          {t.downloadTrack}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* About tab */}
            {activeTab === 'about' && (
              <section className="pb-32">
                <AboutSection />
              </section>
            )}

          </>
        )}
      </main>

      {cartOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-6" onClick={() => { setCartOpen(false); setCheckoutOrder(null); setGuestCheckoutStarted(false); }}>
          <section
            className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/10 bg-[#1d2023] p-5 text-slate-100 shadow-2xl sm:p-7"
            onClick={(event) => event.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={t.cart}
            dir={isRTL ? 'rtl' : 'ltr'}
          >
            <div className="mb-5 flex items-center justify-between gap-4">
              <h2 className="text-xl font-bold">{checkoutOrder ? t.checkout : t.cart}</h2>
              <button
                type="button"
                onClick={() => { setCartOpen(false); setCheckoutOrder(null); setGuestCheckoutStarted(false); }}
                className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label={t.close}
              >
                <X size={20} />
              </button>
            </div>
            {checkoutError && <p className="mb-4 rounded-lg border border-red-700 bg-red-950/50 p-3 text-sm text-red-200">{checkoutError}</p>}
            {cartSyncError && <p className="mb-4 rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-sm text-amber-100">{cartSyncError}</p>}
            {checkoutOrder ? (
              <WhopCheckout
                order={checkoutOrder}
                returnUrl={`${window.location.origin}/?whop_order=${encodeURIComponent(checkoutOrder.order_id)}${checkoutOrder.guest_access_token ? `&guest_token=${encodeURIComponent(checkoutOrder.guest_access_token)}` : ''}`}
              />
            ) : cart.length ? (
              <>
                {!user && guestCheckoutStarted && (
                  <div className="mb-4">
                    <label htmlFor="guest-checkout-email" className="mb-2 block text-sm font-medium text-slate-200">
                      {t.guestEmail}
                    </label>
                    <input
                      id="guest-checkout-email"
                      type="email"
                      autoComplete="email"
                      required
                      value={guestEmail}
                      onChange={(event) => setGuestEmail(event.target.value)}
                      className="w-full rounded-lg border border-white/15 bg-[#151719] px-3 py-2.5 text-white outline-none focus:border-[#c8644b]"
                      placeholder="name@example.com"
                    />
                    <p className="mt-1.5 text-xs text-slate-400">{t.guestEmailHelp}</p>
                  </div>
                )}
                <ul className="divide-y divide-white/10">
                  {cart.map((track) => (
                    <li key={track.id} className="flex items-center justify-between gap-4 py-3">
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{track.title}</p>
                        <p className="text-sm text-slate-400">{track.artist}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-semibold">${Number(track.price).toFixed(2)}</span>
                        <button
                          type="button"
                          onClick={() => setCart((current) => current.filter((item) => item.id !== track.id))}
                          className="rounded-lg p-2 text-slate-400 hover:bg-red-950 hover:text-red-200"
                          aria-label={`${t.remove}: ${track.title}`}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="mt-5 flex items-center justify-between border-t border-white/10 pt-4 text-lg font-bold">
                  <span>{t.cartTotal}</span>
                  <span>${cartTotal.toFixed(2)} USD</span>
                </div>
                <button
                  type="button"
                  disabled={cartLoading}
                  onClick={() => {
                    if (!user && !guestCheckoutStarted) {
                      setGuestCheckoutStarted(true);
                      setCheckoutError('');
                      return;
                    }
                    void beginCheckout();
                  }}
                  className="mt-5 w-full rounded-lg bg-violet-600 px-4 py-3 font-semibold text-white hover:bg-violet-700 disabled:cursor-wait disabled:opacity-60"
                >
                  {cartLoading
                    ? t.creatingCheckout
                    : !user && !guestCheckoutStarted
                      ? t.checkoutAsGuest
                      : t.checkout}
                </button>
              </>
            ) : (
              <p className="py-10 text-center text-slate-400">{t.emptyCart}</p>
            )}
          </section>
        </div>
      )}

      <footer className="border-t border-white/[0.06] bg-[#191a19]">
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 sm:px-6 py-6 text-sm text-slate-400 md:flex-row md:items-center md:justify-between">
          <p>© {new Date().getFullYear()} DJ Bilal Music Store</p>
          <div className="flex flex-wrap items-center gap-4">
            <a
              href="/privacy-policy.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white"
            >
              {t.privacy}
            </a>
            <a
              href="/terms-of-use.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white"
            >
              {t.terms}
            </a>
            <a
              href="/refund-policy.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white"
            >
              {t.refund}
            </a>
            <a
              href="/contact-us.html"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-white"
            >
              {t.contact}
            </a>
          </div>
        </div>
      </footer>

      {/* Player */}
      {currentTrack && (
        <AudioPlayer
          track={currentTrack}
          isPlaying={isPlaying}
          onPlayPause={setIsPlaying}
          onClose={() => {
            setIsPlaying(false);
            setCurrentTrack(null);
          }}
        />
      )}

      {/* Modals */}
      <AuthModal
        isOpen={authModal.isOpen}
        initialMode={authModal.mode}
        onClose={() => setAuthModal({ ...authModal, isOpen: false })}
        onSuccess={() => setAuthModal({ isOpen: false, mode: 'login' })}
        hasGuestCart={cart.length > 0}
        onGuestCheckout={() => {
          setAuthModal({ isOpen: false, mode: 'login' });
          setCheckoutError('');
          setGuestCheckoutStarted(true);
          setCartOpen(true);
        }}
      />
      <AdminDrawer
        isOpen={menuOpen}
        onClose={() => setMenuOpen(false)}
        activeTab={activeTab}
        onNavigate={(tabId) => {
          setActiveTab(tabId);
          setMenuOpen(false);
        }}
        onOpenAuth={(mode) => {
          setMenuOpen(false);
          setAuthModal({ isOpen: true, mode });
        }}
        onLogout={handleLogout}
      />
    </div>
  );
}

export default function App() {
  // If user opened /reset-password, render just the reset page within providers
  if (typeof window !== 'undefined' && window.location.pathname.startsWith('/reset-password')) {
    return (
      <LanguageProvider>
        <AuthProvider>
          <ResetPassword />
        </AuthProvider>
      </LanguageProvider>
    );
  }

  return (
    <LanguageProvider>
      <AuthProvider>
        <TrackProvider>
          <AppContent />
        </TrackProvider>
      </AuthProvider>
    </LanguageProvider>
  );
}
