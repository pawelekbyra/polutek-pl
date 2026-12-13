// Shared building blocks of the legal documents (Terms and Privacy Policy, PL and EN). The documents themselves live in
// TermsPl.tsx, TermsEn.tsx, PrivacyPl.tsx and PrivacyEn.tsx; LegalDocs.tsx is the one public entry point.
import React from 'react';
import { sellerCompanyData, SELLER_ADDRESS, SELLER_NAME } from '@/lib/legal/seller';

/**
 * The service is owned by the company in lib/legal/seller.ts (the same one that sells Premium; see
 * § 1 of the Terms). Every legal document (Terms and Privacy Policy, PL and EN) names it with this one contact address.
 * Name, address and register data are edited ONLY in seller.ts.
 */
export const LEGAL_CONTACT_EMAIL = 'support@polutek.com';

export function LegalSection({ nr, title, children }: { nr: string; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h2 className="flex items-baseline gap-3 text-lg font-black uppercase tracking-tight text-[var(--chan-ink)]">
        <span className="text-primary tabular-nums">{nr}.</span>
        {title}
      </h2>
      <div className="space-y-3 text-[15px] leading-[1.7] text-[var(--chan-body)]">{children}</div>
    </section>
  );
}

/** A chapter of the Terms ("I. Postanowienia ogólne"): groups numbered paragraphs (§). */
export function TermsChapter({ nr, title, children }: { nr: string; title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-8">
      <h2 className="flex items-baseline gap-3 border-b border-[var(--chan-ink)]/10 pb-2 text-lg font-black uppercase tracking-tight text-[var(--chan-ink)]">
        <span className="text-primary tabular-nums">{nr}.</span>
        {title}
      </h2>
      {children}
    </div>
  );
}

/** One paragraph of the Terms ("§ 1. Kto prowadzi Serwis"). */
export function TermsParagraph({ nr, title, children }: { nr: number; title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="flex items-baseline gap-2 text-base font-black tracking-tight text-[var(--chan-ink)]">
        <span className="text-primary tabular-nums">§&nbsp;{nr}.</span>
        {title}
      </h3>
      <div className="space-y-3 text-[15px] leading-[1.7] text-[var(--chan-body)]">{children}</div>
    </section>
  );
}

export const OL = 'list-decimal space-y-2 pl-5';
export const SUB_UL = 'mt-2 list-disc space-y-1 pl-5';
export const SUB_OL = 'mt-2 list-[lower-alpha] space-y-1 pl-5';

export function ContactLink() {
  return (
    <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="underline hover:text-primary">
      {LEGAL_CONTACT_EMAIL}
    </a>
  );
}

export function SiteLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} className="underline hover:text-primary">
      {children}
    </a>
  );
}

export function ExternalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="underline hover:text-primary">
      {children}
    </a>
  );
}

/** The provider's identification block (§ 1 of the Terms, section 1 of the Privacy Policy), with the art. 206 KSH data. */
export function ProviderBlock({ language }: { language: 'pl' | 'en' }) {
  const pl = language === 'pl';
  const data = sellerCompanyData(language);
  const [court, ...division] = data.court.split(', ');
  return (
    <span className="my-2 block border-l-2 border-[var(--chan-ink)]/15 pl-3 text-[var(--chan-ink)]">
      <strong>{SELLER_NAME}</strong>
      <br />
      {SELLER_ADDRESS}
      <br />
      {pl ? 'Rejestr przedsiębiorców KRS: ' : 'Register of entrepreneurs (KRS): '}
      {court},{' '}
      {/* The division moves to the next line as a whole; it wraps inside only on a screen narrower than itself. */}
      <span className="inline-block">{division.join(', ')}</span>
      <br />
      KRS {data.krs} · NIP {pl ? '' : '(tax ID) '}{data.nip} · REGON {pl ? '' : '(business ID) '}{data.regon}
      <br />
      e-mail: <ContactLink />
    </span>
  );
}

export function CookieName({ children }: { children: React.ReactNode }) {
  return <code className="rounded bg-[var(--chan-ink)]/5 px-1 text-[13px]">{children}</code>;
}

export const TABLE = 'w-full border-collapse text-left text-[13px] leading-[1.5] sm:text-[14px]';
export const TH = 'border-b-2 border-[var(--chan-ink)]/15 py-2 pr-3 align-bottom font-black text-[var(--chan-ink)] last:pr-0';
export const TD = 'border-b border-[var(--chan-ink)]/10 py-2 pr-3 align-top hyphens-auto last:pr-0';

/** One row of the "purpose → legal basis → how long" table. */
export function PurposeRow({ purpose, basis, period }: { purpose: React.ReactNode; basis: React.ReactNode; period: React.ReactNode }) {
  return (
    <tr>
      <td className={TD}>{purpose}</td>
      <td className={TD}>{basis}</td>
      <td className={TD}>{period}</td>
    </tr>
  );
}
