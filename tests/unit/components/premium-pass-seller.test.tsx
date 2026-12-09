/** @vitest-environment jsdom */
// patron zone: the seller card (steps 1-3) and the provider-neutral security footer of the checkout.
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { txFor } from '../i18n/mock-language';
import { PATRON_SELLER } from '@/app/components/premium-pass/pass-copy';
import { PassSellerCard } from '@/app/components/premium-pass/PassSellerCard';
import { PassSecurityFooter } from '@/app/components/premium-pass/PassSecurityFooter';

afterEach(() => {
  cleanup();
  PATRON_SELLER.nip = null;
  PATRON_SELLER.krs = null;
});

describe('seller card', () => {
  it('shows the NBSP-protected seller name and only the registered office while no NIP/KRS is configured', () => {
    render(<PassSellerCard tx={txFor('pl')} />);
    const card = screen.getByRole('region', { name: 'Sprzedawca' });
    // The label is on its own row and the company name (bold) on the next one, so the name never breaks away from it.
    expect(card.querySelector('[class*="sellerLabel"]')?.textContent).toBe('Sprzedawca:');
    expect(card.querySelector('b')?.textContent).toBe('POLUTEK00a0sp.00a0z00a0o.o.');
    expect(card).not.toHaveTextContent('sp. z o.o.');
    expect(card).toHaveTextContent('ul. Złota 7/28, 00-019 Warszawa');
    expect(card).not.toHaveTextContent('Spółka zarejestrowana');
    // The label span and one details line (the office only, no NIP/KRS).
    expect(card.querySelectorAll('[class*="sellerCardText"] > span')).toHaveLength(2);
    expect(card).not.toHaveTextContent('NIP');
    expect(card).not.toHaveTextContent('KRS');
  });

  it('shows the NIP under the name only when one is configured', () => {
    PATRON_SELLER.nip = '1234567890';
    render(<PassSellerCard tx={txFor('pl')} />);
    expect(screen.getByRole('region', { name: 'Sprzedawca' })).toHaveTextContent('NIP: 1234567890');
  });

  it('shows the office, NIP and KRS under the name once NIP and KRS are configured', () => {
    Object.assign(PATRON_SELLER, { nip: '1234563218', krs: '0000123456' });
    render(<PassSellerCard tx={txFor('pl')} />);
    expect(screen.getByRole('region', { name: 'Sprzedawca' })).toHaveTextContent('ul. Złota 7/28, 00-019 Warszawa, NIP: 1234563218, KRS: 0000123456');
    cleanup();
    render(<PassSellerCard tx={txFor('en')} />);
    expect(screen.getByRole('region', { name: 'Seller' })).toHaveTextContent('Tax ID (NIP): 1234563218, Company register (KRS): 0000123456');
  });

  it('is a passive card: no button, no extra paragraph', () => {
    render(<PassSellerCard tx={txFor('pl')} mode="live" />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('region', { name: 'Sprzedawca' })).not.toHaveTextContent('Zakupu dokonujesz');
  });

  it('the compact variant (step 3) is one line, without a button', () => {
    PATRON_SELLER.nip = '1234567890';
    render(<PassSellerCard tx={txFor('pl')} compact />);
    const card = screen.getByRole('region', { name: 'Sprzedawca' });
    expect(card.textContent?.replace(/ /g, ' ')).toContain('Sprzedawca: POLUTEK sp. z o.o.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('speaks English too', () => {
    render(<PassSellerCard tx={txFor('en')} />);
    const card = screen.getByRole('region', { name: 'Seller' });
    expect(card).toHaveTextContent('Seller:');
    expect(card).not.toHaveTextContent('registered in Poland');
  });
});

describe('security footer', () => {
  it('real payments: encrypted + trusted provider, never names Stripe or claims anything about demo', () => {
    for (const lang of ['pl', 'en'] as const) {
      const { container, unmount } = render(<PassSecurityFooter tx={txFor(lang)} demo={false} language={lang} />);
      expect(container.textContent).toMatch(lang === 'pl' ? /szyfrowana.*zaufany operator płatności.*Nie przechowujemy danych karty/ : /encrypted.*trusted provider.*never store your card/);
      expect(container.textContent).not.toMatch(/stripe/i);
      unmount();
    }
  });

  it('demo: says nothing is charged and does not claim real processing', () => {
    const { container } = render(<PassSecurityFooter tx={txFor('pl')} demo language="pl" />);
    expect(container).toHaveTextContent('Tryb demonstracyjny: nic nie zostanie pobrane.');
    expect(container.textContent).not.toMatch(/szyfrowana|operatora|stripe/i);
  });
});
