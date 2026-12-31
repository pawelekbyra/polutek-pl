import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import {
  LEGAL_CONTACT_EMAIL,
  PolitykaContent,
  PrivacyContentEn,
  RegulaminContent,
  TermsContentEn,
} from '@/app/components/legal/LegalDocs';
import { SESSION_COOKIE_PREFIX, SESSION_EXPIRES_IN_SECONDS } from '@/lib/auth/config';
import { UNVERIFIED_ACCOUNT_RETENTION_DAYS } from '@/lib/auth/prune-unverified';
import { AUTHOR_DELETED_COMMENT_RETENTION_DAYS } from '@/lib/modules/comments/application/purge-deleted-comments.use-case';
import { EXPORT_MAX_ITEMS_PER_CATEGORY } from '@/lib/modules/users/application/export-own-data.use-case';
import { TECHNICAL_DATA_RETENTION_DAYS } from '@/lib/modules/privacy/domain/retention';
import { TELEMETRY_AGGREGATE_RETENTION_MONTHS, TELEMETRY_RAW_RETENTION_DAYS } from '@/lib/telemetry/retention';

const DOCS = { RegulaminContent, PolitykaContent, TermsContentEn, PrivacyContentEn };
const POLICIES = { PolitykaContent, PrivacyContentEn };

function html(Doc: () => React.ReactElement) {
  return renderToStaticMarkup(React.createElement(Doc));
}

function text(Doc: () => React.ReactElement) {
  return html(Doc).replace(/<[^>]+>/g, ' ').replace(/&#x27;|&apos;/g, "'").replace(/\s+/g, ' ').replace(/ ([:;,.])/g, '$1');
}

function count(markup: string, tag: string) {
  return (markup.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length;
}

describe('legal documents consistency', () => {
  it('every document names the same operator, address and contact email', () => {
    expect(LEGAL_CONTACT_EMAIL).toBe('support@polutek.com');
    for (const [name, Doc] of Object.entries(DOCS)) {
      const rendered = text(Doc);
      expect(rendered, name).toContain('PAWEŁ PERFECT INC.');
      expect(rendered, name).not.toMatch(/sp\. z o\.o\.|POLUTEK MEDIA|P\.S\.A\./);
      expect(rendered, name).toContain('ul. Złota 7/28, 00-019');
      expect(rendered, name).not.toMatch(/Złota 75|00-819|prowadzi osoba fizyczna|run by a private individual/);
      expect(rendered, name).toContain(LEGAL_CONTACT_EMAIL);
      expect(rendered, name).not.toMatch(/Kutashi|LLC ID|EIN\b/);
    }
  });

  it('the privacy policy states the real per-category export limit and the truncation notice', () => {
    expect(EXPORT_MAX_ITEMS_PER_CATEGORY).toBe(10_000);
    expect(text(PolitykaContent)).toContain('Eksport obejmuje do 10 000 najnowszych pozycji każdej kategorii aktywności');
    expect(text(PolitykaContent)).toContain('plik zawiera informację o obcięciu');
    expect(text(PrivacyContentEn)).toContain('up to the 10,000 most recent items of each activity category');
    expect(text(PrivacyContentEn)).toContain('the file states that it was truncated');
  });

  it('the privacy policy does not name retired providers', () => {
    for (const [name, Doc] of Object.entries(POLICIES)) {
      expect(text(Doc), name).not.toMatch(/\b(Clerk|Vercel|Neon|Mux|Upstash|Workspace|YouTube|Vimeo|jsDelivr|DiceBear)\b/i);
    }
  });

  it('the privacy policy names every provider the code actually sends personal data to', () => {
    for (const [name, Doc] of Object.entries(POLICIES)) {
      const rendered = text(Doc);
      for (const provider of ['Hetzner', 'Cloudflare', 'Stripe', 'Amazon Web Services', 'Resend', 'Google', 'Gmail', 'Turnstile']) {
        expect(rendered, `${name}: ${provider}`).toContain(provider);
      }
    }
  });

  it('the privacy policy lists the cookies the app sets under their real names', () => {
    for (const [name, Doc] of Object.entries(POLICIES)) {
      const rendered = text(Doc);
      for (const cookie of [`${SESSION_COOKIE_PREFIX}.*`, 'app-language', '__stripe_mid', '__stripe_sid', 'g_state']) {
        expect(rendered, `${name}: ${cookie}`).toContain(cookie);
      }
    }
  });

  it('retention periods stated in the policy match what the code enforces', () => {
    expect(SESSION_EXPIRES_IN_SECONDS).toBe(30 * 24 * 60 * 60);
    expect(UNVERIFIED_ACCOUNT_RETENTION_DAYS).toBe(7);
    expect(AUTHOR_DELETED_COMMENT_RETENTION_DAYS).toBe(30);

    const pl = text(PolitykaContent);
    expect(pl).toContain(`niepotwierdzonym e-mailem usuwamy po ${UNVERIFIED_ACCOUNT_RETENTION_DAYS} dniach`);
    expect(pl).toContain(`usuniętego komentarza kasujemy po ${AUTHOR_DELETED_COMMENT_RETENTION_DAYS} dniach`);
    expect(pl).toContain('sesja logowania wygasa po 30 dniach');
    expect(pl).toContain('pp.*: logowanie, do 30 dni');

    const en = text(PrivacyContentEn);
    expect(en).toContain(`unconfirmed email is deleted after ${UNVERIFIED_ACCOUNT_RETENTION_DAYS} days`);
    expect(en).toContain(`deleted comment is erased after ${AUTHOR_DELETED_COMMENT_RETENTION_DAYS} days`);
    expect(en).toContain('sign-in session expires after 30 days');
    expect(en).toContain('pp.*: sign-in, up to 30 days');
  });

  it('the privacy policy describes passkey data (public key only, private key stays on the device)', () => {
    expect(text(PolitykaContent)).toContain('klucze dostępu (klucz publiczny, identyfikator i nazwa urządzenia; klucz prywatny zostaje na Twoim urządzeniu)');
    expect(text(PrivacyContentEn)).toContain('passkeys (public key, identifier and device name; the private key stays on your device)');
  });

  it('the IP / browser-data period in the policy is the one the retention cron enforces', () => {
    expect(TECHNICAL_DATA_RETENTION_DAYS).toBe(90);
    expect(text(PolitykaContent)).toContain(
      `adres IP i dane przeglądarki zapisane w naszej bazie usuwamy po ${TECHNICAL_DATA_RETENTION_DAYS} dniach`,
    );
    expect(text(PrivacyContentEn)).toContain(
      `we erase IP addresses and browser data stored in our database after ${TECHNICAL_DATA_RETENTION_DAYS} days`,
    );
    // Expired sessions and e-mail links are deleted daily (prune-expired-auth), account deletion erases comment text.
    expect(text(PolitykaContent)).toContain('Wygasłe sesje i linki z e-maili kasujemy codziennie');
    expect(text(PrivacyContentEn)).toContain('Expired sessions and email links are erased daily');
    expect(text(PolitykaContent)).toContain('treść Twoich komentarzy');
    expect(text(PrivacyContentEn)).toContain('the text of your comments');
  });

  it('the statistics described in the policy match the telemetry code: periods, no cookies, opt-out signals', () => {
    expect(TELEMETRY_RAW_RETENTION_DAYS).toBe(90);
    expect(TELEMETRY_AGGREGATE_RETENTION_MONTHS).toBe(25);
    const pl = text(PolitykaContent);
    expect(pl).toContain(`zdarzenia statystyczne – ${TELEMETRY_RAW_RETENTION_DAYS} dni`);
    expect(pl).toContain(`dzienne zestawienia – ${TELEMETRY_AGGREGATE_RETENTION_MONTHS} miesięcy`);
    expect(pl).toContain('Global Privacy Control lub Do Not Track');
    expect(pl).toContain('Statystyki z pkt 2 działają bez cookies i bez pamięci przeglądarki');
    const en = text(PrivacyContentEn);
    expect(en).toContain(`statistics events – ${TELEMETRY_RAW_RETENTION_DAYS} days`);
    expect(en).toContain(`daily summaries – ${TELEMETRY_AGGREGATE_RETENTION_MONTHS} months`);
    expect(en).toContain('Global Privacy Control or Do Not Track');
    expect(en).toContain('without cookies and without browser storage');
  });

  it('the policy says Google sign-in (g_state) starts only after the sign-in window is opened', () => {
    expect(text(PolitykaContent)).toContain('g_state: logowanie przez Google, po otwarciu okna logowania');
    expect(text(PrivacyContentEn)).toContain('g_state: Google sign-in, after you open the sign-in window');
  });

  it('the Polish and English versions have the same structure', () => {
    for (const [pl, en] of [
      [RegulaminContent, TermsContentEn],
      [PolitykaContent, PrivacyContentEn],
    ] as const) {
      const a = html(pl);
      const b = html(en);
      for (const tag of ['section', 'h2', 'h3', 'li', 'p', 'code', 'a', 'strong', 'table', 'tr', 'td']) {
        expect(count(b, tag), `${en.name} <${tag}>`).toBe(count(a, tag));
      }
    }
  });

  it('the privacy policy does not describe a tip as buying access', () => {
    for (const [name, Doc] of Object.entries(POLICIES)) {
      expect(text(Doc), name).not.toMatch(/obsługa dostępu|handling access/i);
    }
  });

  it('every document shows the NIP line the owner chose (no REGON) and the WWW.POLUTEK.COM domain (owner 2026-12-20)', () => {
    // Owner: zeros until the real NIP is known (seller.ts); REGON is not shown (owner 2026-12-20).
    for (const [name, Doc] of Object.entries(DOCS)) {
      const rendered = text(Doc);
      expect(rendered, name).toMatch(/NIP (\(tax ID\) )?0000000000/);
      expect(rendered, name).not.toMatch(/REGON/);
      expect(rendered, name).toContain('WWW.POLUTEK.COM');
      expect(rendered.replaceAll(LEGAL_CONTACT_EMAIL, ''), name).not.toMatch(/pawelperfect\.(com|pl)|polutek\.pl/i);
      expect(rendered, name).not.toMatch(/Twórc|the Creator/);
    }
  });

  it('the provider block shows the e-mail in the Privacy Policy but not in § 1 point 1 of the Terms (owner 2026-12-20)', () => {
    for (const [name, Doc] of Object.entries(DOCS)) {
      const markup = html(Doc);
      const isTerms = /Regulamin|Terms/.test(name);
      expect(markup.includes('e-mail: <a'), name).toBe(!isTerms);
      // The Terms still print the address once, in point 3 (contact).
      expect((markup.match(/support@polutek\.com/g) ?? []).length >= 1, name).toBe(true);
    }
  });

  it('the Terms bold the key consumer promises (PL and EN)', () => {
    const pl = html(RegulaminContent);
    for (const phrase of [
      'Premium nie odnawia się automatycznie.',
      'w ciągu 14 dni od jej zawarcia',
      'Brak odpowiedzi w tym terminie oznacza uznanie reklamacji.',
      'odstąpienie jest w pełni bezpłatne',
    ]) expect(pl).toContain(`<strong>${phrase}</strong>`);
    const en = html(TermsContentEn);
    for (const phrase of [
      'Premium does not renew automatically.',
      'within 14 days of its conclusion',
      'No reply within this period means the complaint is accepted.',
      'withdrawal is completely free of charge',
    ]) expect(en).toContain(`<strong>${phrase}</strong>`);
  });

  it("the Terms have the 20 paragraphs of the owner's final text, in six chapters, effective from the legal version date", () => {
    for (const Doc of [RegulaminContent, TermsContentEn]) {
      const markup = html(Doc);
      expect(count(markup, 'h2'), Doc.name).toBe(6);
      expect(count(markup, 'h3'), Doc.name).toBe(20);
    }
    expect(text(RegulaminContent)).toContain('Regulamin obowiązuje od 26 grudnia 2026 r.');
    expect(text(TermsContentEn)).toContain('These Terms are effective as of 26 December 2026.');
  });

  it('the privacy policy has the eleven sections, the backup period and the supervisory authority address', () => {
    for (const [name, Doc] of Object.entries(POLICIES)) expect(count(html(Doc), 'section'), name).toBe(11);
    expect(text(PolitykaContent)).toContain('kopie kasujemy automatycznie po 30 dniach');
    expect(text(PrivacyContentEn)).toContain('backups are deleted automatically after 30 days');
    expect(text(PolitykaContent)).toContain('ul. Stawki 2, 00-193 Warszawa');
    expect(text(PrivacyContentEn)).toContain('ul. Stawki 2, 00-193 Warszawa');
  });
});
