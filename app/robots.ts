import { MetadataRoute } from 'next';
import { getBaseUrl } from '@/lib/utils';
import { SITE_IS_BETA } from '@/lib/site-stage';
import { SUPPORTED_LOCALES } from '@/lib/i18n/routing';

export default function robots(): MetadataRoute.Robots {
  // Beta (owner's rule 2026-12-08: noindex everywhere): crawling of the whole site is disallowed and no
  // sitemap is advertised. Pages also carry meta robots noindex and the X-Robots-Tag header (next.config.mjs).
  if (SITE_IS_BETA) {
    return { rules: { userAgent: '*', disallow: '/' } };
  }
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/admin/',
        '/api/',
        // Search result pages are thin and infinite; the sitemap does not list them either.
        ...SUPPORTED_LOCALES.map((locale) => `/${locale}/search`),
        '/search',
      ],
    },
    sitemap: `${getBaseUrl()}/sitemap.xml`,
  };
}
