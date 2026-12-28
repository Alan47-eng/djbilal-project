import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLang] = useState(() => {
    if (typeof window === 'undefined') return 'en';
    const saved = localStorage.getItem('app_lang');
    return saved === 'ar' ? 'ar' : 'en';
  });

  useEffect(() => {
    localStorage.setItem('app_lang', lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    const isResetPasswordPage = window.location.pathname.startsWith('/reset-password');
    document.title = isResetPasswordPage
      ? lang === 'ar'
        ? 'إعادة تعيين كلمة المرور | DJ Bilal Music Store'
        : 'Reset Password | DJ Bilal Music Store'
      : lang === 'ar'
        ? 'دي جي بلال | ريمكسات عربية وموسيقى أعراس'
        : 'DJ Bilal | Arabic DJ Remixes, Wedding Mixes, Remix Store';
  }, [lang]);

  const value = useMemo(() => ({
    lang,
    setLang,
    isRTL: lang === 'ar',
  }), [lang]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within LanguageProvider');
  }
  return context;
}
