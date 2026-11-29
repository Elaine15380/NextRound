"use client";

import { useLocale } from "next-intl";
import { useCallback } from "react";

/** Translate application chrome only; user-provided content is left untouched. */
export function useLanguage() {
  const locale = useLocale();
  return useCallback((chinese: string, english: string) => locale === "zh" ? chinese : english, [locale]);
}
