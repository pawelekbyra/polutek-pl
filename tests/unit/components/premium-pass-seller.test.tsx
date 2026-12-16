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
});

describe('seller card', () => {
  it('shows the NBSP-protected seller name and nothing else: no address, no register numbers', () => {
    PATRON_SELLER.nip = '1234563218';
    render(<PassSellerCard tx={txFor('pl')} />);
    const card = screen.getByRole('region', { name: 'Sprzedawca' });
    expect(card.querySelector('[class*="sellerLabel"]')?.textContent).toBe('Sprzedawca:');
    expect(card.querySelector('b')?.textContent).toBe('POLUTEK\u00a0MEDIA\u00a0LLC');
    for (const gone of ['Wyoming', 'ul.', 'NIP', 'EIN', '1234563218']) expect(card).not.toHaveTextContent(gone);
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
    expect(card.textContent?.replace(/ /g, ' ')).toContain('Sprzedawca: POLUTEK MEDIA LLC');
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
