"use client";

import { useEffect } from "react";

export function LocaleHtmlLang({ locale }: { locale: string }) {
  useEffect(() => { document.documentElement.lang = locale === "zh" ? "zh-CN" : locale; }, [locale]);
  return null;
}
