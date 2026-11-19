import createMiddleware from "next-intl/middleware";
import { NextRequest, NextResponse } from "next/server";
import { locales, defaultLocale } from "./i18n";

const intlMiddleware = createMiddleware({
  locales,
  defaultLocale,
  // Don't prefix the default locale (e.g., /about instead of /en/about)
  localePrefix: "as-needed",

  // Always serve `defaultLocale` (en) at root, regardless of the visitor's
  // Accept-Language header. The user opts into Polish via the LanguageSwitcher.
  localeDetection: false,
});

export default function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname.replace(/\/$/, "") || "/";
  const locale = locales.find((item) => pathname === `/${item}`);
  if (pathname === "/" || locale) {
    const target = request.nextUrl.clone();
    target.pathname = locale && locale !== defaultLocale ? `/${locale}/interview` : "/interview";
    return NextResponse.redirect(target);
  }
  return intlMiddleware(request);
}

export const config = {
  matcher: [
    // Match all pathnames except for:
    // - /api (API routes)
    // - /_next (Next.js internals)
    // - /static (inside /public)
    // - /_vercel (Vercel internals)
    // - All root files like favicon.ico, robots.txt, etc.
    // - App-router metadata convention routes (icon, apple-icon, opengraph-image,
    //   twitter-image, manifest.*, robots, sitemap) — these are dotless URLs
    //   that Next.js generates from src/app/{icon,apple-icon,…}.tsx and would
    //   otherwise be redirected to /{locale}/icon → 404.
    "/((?!api|_next|_vercel|static|icon$|apple-icon$|opengraph-image$|twitter-image$|manifest|robots$|sitemap$|.*\\..*).*)",
  ],
};
