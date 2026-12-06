import React, { createContext, useContext, useMemo } from "react";
import { en, type TranslationDict } from "./en";
import { pt } from "./pt";
import type { AppLanguage } from "../types/system";

const DICTIONARIES: Record<AppLanguage, TranslationDict> = {
  en,
  pt,
};

export function normalizeLanguage(lang?: string | null): AppLanguage {
  return lang === "pt" ? "pt" : "en";
}

export function formatTemplate(
  template: string,
  params?: Record<string, string | number>
): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    params[key] !== undefined ? String(params[key]) : `{${key}}`
  );
}

interface I18nContextValue {
  lang: AppLanguage;
  t: TranslationDict;
  fmt: (template: string, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: "en",
  t: en,
  fmt: formatTemplate,
});

export function I18nProvider({
  language,
  children,
}: {
  language?: string | null;
  children: React.ReactNode;
}) {
  const value = useMemo<I18nContextValue>(() => {
    const lang = normalizeLanguage(language);
    return {
      lang,
      t: DICTIONARIES[lang],
      fmt: formatTemplate,
    };
  }, [language]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}
