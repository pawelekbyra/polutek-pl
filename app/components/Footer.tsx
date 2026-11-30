'use client';

import React from 'react';
import Link from 'next/link';
import { useLanguage } from './LanguageContext';
import { getLocalizedHref } from '@/lib/i18n/routing';

const Footer = () => {
  const { language, tx } = useLanguage();

  const linkClass =
    "relative whitespace-nowrap font-sans text-[12.5px] font-medium text-[var(--chan-muted)] transition-colors duration-200 hover:text-[var(--chan-ink)] after:absolute after:inset-x-0 after:-bottom-1 after:h-px after:origin-left after:scale-x-0 after:bg-[var(--chan-blue)] after:transition-transform after:duration-200 hover:after:scale-x-100";

  return (
    <footer className="relative bg-[var(--chan-nav)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,var(--cm-line-92)_18%,var(--cm-line-92)_82%,transparent)]"
      />
      <div className="mx-auto flex max-w-[1180px] flex-col items-center justify-center gap-[14px] px-6 pb-[26px] pt-[14px] md:flex-row md:py-[26px] md:justify-between md:gap-[14px]">
        {/* Empty twin of the links column: equal flexible side columns keep the brand centred on desktop. */}
        <div aria-hidden="true" className="hidden md:block md:flex-1" />

        {/* pl- offsets the trailing letter-spacing, so the name sits exactly on the centre line. */}
        <span className="font-brand order-2 pl-[0.22em] text-center text-[12px] font-bold uppercase leading-none tracking-[0.22em] text-[var(--chan-muted-2)] md:order-none">
          WWW.PAWELPERFECT.COM
        </span>

        <div className="order-1 flex shrink-0 items-center justify-center gap-[26px] text-center leading-none md:order-none md:flex-1 md:justify-end">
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
