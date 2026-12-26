'use client';

import React from 'react';
import Link from 'next/link';
import { useLanguage } from './LanguageContext';
import { getLocalizedHref } from '@/lib/i18n/routing';
import SocialIcons from './footer/SocialIcons';
import { FOOTER_MARK_TEXT } from '@/lib/brand';

const Footer = () => {
  const { language, tx } = useLanguage();

  const linkClass =
    "relative whitespace-nowrap font-sans text-[12.5px] font-medium text-[var(--chan-muted)] transition-colors duration-200 hover:text-[var(--chan-ink)] after:absolute after:inset-x-0 after:-bottom-1 after:h-px after:origin-left after:scale-x-0 after:bg-[var(--chan-blue)] after:transition-transform after:duration-200 hover:after:scale-x-100";

  return (
    <footer data-site-footer className="relative bg-[var(--chan-nav)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--cm-line-92)_18%,var(--cm-line-92)_82%,transparent)]"
      />
      <div className="mx-auto flex max-w-[1180px] flex-col items-center justify-center gap-[14px] md:items-baseline px-6 pb-5 pt-[5px] md:flex-row md:py-[26px] md:justify-between md:gap-[14px]">
        {/* Equal flexible side columns keep the brand centred on desktop. */}
        {/* Phone: -mb makes the visible gap icons-to-name equal the one name-to-links (~18px of ink);
            the link padding (invisible) would otherwise add to it. */}
        <div className="order-1 flex justify-center max-md:-mb-[7.25px] md:order-none md:flex-1 md:justify-start">
          <SocialIcons groupLabel={tx("Media społecznościowe", "Social media")} />
        </div>

        {/* pl- offsets the trailing letter-spacing, so the name sits exactly on the centre line. */}
        <span className="font-brand order-2 pl-[0.22em] text-center text-[12px] font-bold uppercase leading-none tracking-[0.22em] text-[var(--chan-muted-2)] md:order-none">
          {FOOTER_MARK_TEXT}
        </span>

        <div className="order-3 flex max-w-full shrink-0 flex-wrap items-baseline justify-center gap-x-5 gap-y-2 text-center lg:gap-[26px] leading-none md:order-none md:flex-1 md:justify-end">
          <Link href={getLocalizedHref(language, "terms")} className={linkClass}>
            {tx("Regulamin", "Terms")}
          </Link>
          <Link href={getLocalizedHref(language, "privacy")} className={linkClass}>
            {tx("Polityka prywatności", "Privacy Policy")}
          </Link>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
