import React, { createContext, useContext, useEffect, useState } from 'react';
import { translations } from '../i18n/translations';

const LanguageContext = createContext(null);

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState(() => localStorage.getItem('foodshare_lang') || 'en');

  useEffect(() => {
    document.documentElement.lang = lang;
    localStorage.setItem('foodshare_lang', lang);
  }, [lang]);

  const setLang = (next) => {
    setLangState(next === 'ta' ? 'ta' : 'en');
  };

  const t = (key, fallback) => {
    return translations[lang]?.[key] || translations.en?.[key] || fallback || key;
  };

  return (
    <LanguageContext.Provider value={{ lang, setLang, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  const ctx = useContext(LanguageContext);
  if (!ctx) throw new Error('useLanguage must be used within LanguageProvider');
  return ctx;
}
