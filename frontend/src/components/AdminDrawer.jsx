import React, { useEffect } from 'react';
import {
  Gift,
  LogIn,
  LogOut,
  Library,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import AdminDashboard from './AdminDashboard';

const AdminDrawer = ({ isOpen, onClose, activeTab, onNavigate, onOpenAuth, onLogout }) => {
  const { user } = useAuth();
  const { lang, isRTL } = useLanguage();
  const t = lang === 'ar'
    ? {
      albums: 'الألبومات',
      account: 'الحساب',
      browse: 'تصفح الألبومات والمقاطع المجانية من هنا.',
      close: 'إغلاق القائمة',
      free: 'مجاني',
      login: 'تسجيل الدخول',
      logout: 'تسجيل الخروج',
      menu: 'القائمة',
      register: 'إنشاء حساب',
      siteMenu: 'قائمة الموقع',
    }
    : {
      albums: 'Albums',
      account: 'Account',
      browse: 'Quickly browse albums and free tracks from here.',
      close: 'Close menu',
      free: 'Free',
      login: 'Sign In',
      logout: 'Logout',
      menu: 'Menu',
      register: 'Sign Up',
      siteMenu: 'Site Menu',
    };

  useEffect(() => {
    if (!isOpen || user?.is_admin) return undefined;
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, user?.is_admin]);

  if (!isOpen) return null;

  if (user?.is_admin) {
    return (
      <AdminDashboard
        onClose={onClose}
        onNavigate={onNavigate}
        onLogout={onLogout}
      />
    );
  }

  const menuItems = [
    { id: 'albums', label: t.albums, icon: <Library size={16} /> },
    { id: 'free', label: t.free, icon: <Gift size={16} /> },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/60" onClick={onClose}>
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={t.menu}
        dir={isRTL ? 'rtl' : 'ltr'}
        className={`absolute top-0 flex h-full w-full max-w-sm flex-col border-white/[0.08] bg-[#222321] text-slate-100 shadow-2xl shadow-black/40 ${isRTL ? 'right-0 border-l' : 'left-0 border-r'}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
          <div>
            <h2 className="text-xl font-bold">{t.menu}</h2>
            <p className="text-sm text-slate-400">{user ? user.email : 'DJ Bilal Music Store'}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t.close} className="rounded-full p-2 hover:bg-slate-800">
            <X size={18} />
          </button>
        </div>

        <div className="space-y-3 border-b border-slate-800 px-5 py-4">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{t.siteMenu}</p>
          <div className="grid grid-cols-2 gap-2">
            {menuItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate?.(item.id)}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold transition-colors ${
                  activeTab === item.id
                    ? 'border-violet-500 bg-violet-500/15 text-violet-200'
                    : 'border-[#41464b] bg-[#292d31] text-slate-200 hover:bg-[#363b40]'
                }`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {!user ? (
          <div className="space-y-2 border-b border-slate-800 px-5 py-4">
            <button
              type="button"
              onClick={() => onOpenAuth?.('login')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#383c40] px-4 py-2.5 font-semibold text-white hover:bg-[#484d52]"
            >
              <LogIn size={16} />
              {t.login}
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth?.('register')}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 font-semibold text-white hover:bg-violet-700"
            >
              <UserPlus size={16} />
              {t.register}
            </button>
          </div>
        ) : (
          <div className="space-y-2 border-b border-slate-800 px-5 py-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-slate-500">{t.account}</p>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 font-semibold text-white hover:bg-red-700"
            >
              <LogOut size={16} />
              {t.logout}
            </button>
          </div>
        )}

        <div className="px-5 py-4 text-sm text-slate-400">
          {t.browse}
        </div>
      </aside>
    </div>
  );
};

export default AdminDrawer;
