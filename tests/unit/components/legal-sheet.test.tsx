/** @vitest-environment jsdom */
// Legal sheet (docs/architecture/patron-zone.md, "Dokumenty prawne w kasie"): every link to a legal document inside the patron
// checkout opens ONE shared sheet on top of the checkout (nested dialog) instead of a new tab, in every step, and the
// checkout under it keeps its state. Stripe.js is a stub: no network, no charge.
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { txFor } from '../i18n/mock-language';
import { buildPremiumPassOffer } from '@/lib/modules/patron-zone/domain/offer';

vi.mock('@/lib/auth/react', () => ({
  useAuth: () => ({ userId: 'u1', isLoaded: true }),
  useUser: () => ({ user: { primaryEmailAddress: { emailAddress: 'pawel.perfect@gmail.com' } } }),
}));
vi.mock('@/app/components/LanguageContext', () => ({ useLanguage: () => ({ language: 'pl', tx: txFor('pl') }) }));
vi.mock('@/lib/payments/stripe-browser', () => ({ getStripeBrowser: vi.fn(() => Promise.resolve(null)) }));

const { PassCheckoutSheet } = await import('@/app/components/premium-pass/PassCheckoutSheet');
const { LegalLink } = await import('@/app/components/legal/legal-sheet-context');

const N = (text: string) => (name: string) => name.replace(/\s/g, ' ') === text;
const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), 'utf8');

const TERMS = 'Regulamin serwisu';
const PRIVACY = 'Polityka Prywatności';

function renderCheckout() {
  const offer = buildPremiumPassOffer({ signedIn: true, premiumCount: 2 });
  const onOpenChange = vi.fn();
  render(<PassCheckoutSheet open onOpenChange={onOpenChange} offer={offer} onWatch={() => undefined} />);
  return { onOpenChange };
}

const checkout = () => screen.getByRole('dialog', { name: 'Dostęp Premium' });
const sheet = (name: string) => screen.findByRole('dialog', { name });

async function toStep2() {
  fireEvent.click(within(checkout()).getByRole('button', { name: N('Dalej · 29,99 zł') }));
  await within(checkout()).findByRole('heading', { name: 'Metoda płatności' });
}
async function toStep3() {
  await toStep2();
  fireEvent.click(within(checkout()).getByRole('button', { name: N('Dalej · 29,99 zł') }));
  await within(checkout()).findByRole('heading', { name: 'Płatność' });
}

describe('legal sheet in the patron checkout', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ offer: {}, pass: { state: 'none' } }), { status: 200 })));
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('step 1: the footer link keeps a real href and a plain click opens the sheet instead of a new tab', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    const open = vi.spyOn(window, 'open');
    const terms = within(checkout()).getByRole('link', { name: 'Regulamin' });
    expect(terms).toHaveAttribute('href', '/regulamin'); // the site Terms page, works without JavaScript
    expect(terms).toHaveAttribute('target', '_blank');
    expect(terms).toHaveAttribute('aria-haspopup', 'dialog');
    expect(fireEvent.click(terms)).toBe(false); // default (navigation) prevented
    const dialog = await sheet(TERMS);
    expect(await within(dialog).findByText(/Kto prowadzi Serwis/, {}, { timeout: 5000 })).toBeInTheDocument(); // the real Terms, the same component as /regulamin
    expect(within(dialog).queryByText(/projekt regulaminu/)).toBeNull();
    expect(open).not.toHaveBeenCalled();
  });

  it('a modified click (Ctrl) is left to the browser: no sheet', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    const terms = within(checkout()).getByRole('link', { name: 'Regulamin' });
    expect(fireEvent.click(terms, { ctrlKey: true })).toBe(true);
    expect(screen.queryByRole('dialog', { name: TERMS })).toBeNull();
  });

  it('is a proper modal dialog: role, aria-modal, labelled by its title, a fixed Close button, the new-tab fallback, no test ribbon', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    fireEvent.click(within(checkout()).getByRole('link', { name: 'Polityka prywatności' }));
    const dialog = await sheet(PRIVACY);
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const title = within(dialog).getByRole('heading', { name: PRIVACY });
    expect(dialog.getAttribute('aria-labelledby')).toBe(title.id);
    expect(await within(dialog).findByText(/Administratorem Twoich danych osobowych jest/, {}, { timeout: 5000 })).toBeInTheDocument(); // the existing Privacy Policy text, unchanged
    expect(within(dialog).getByRole('button', { name: 'Zamknij' })).toBeInTheDocument();
    const newTab = within(dialog).getByRole('link', { name: 'Otwórz w nowej karcie' });
    expect(newTab).toHaveAttribute('href', expect.stringContaining('polityka-prywatnosci'));
    expect(newTab).toHaveAttribute('target', '_blank');
    expect(dialog.querySelector('[data-demo-ribbon]')).toBeNull();
    expect(document.querySelector('[data-demo-ribbon]')).toBeNull();
  });

  it('Escape closes only the sheet, never the checkout, and focus returns to the link that opened it', async () => {
    const { onOpenChange } = renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    const link = within(checkout()).getByRole('link', { name: 'Regulamin' });
    link.focus();
    fireEvent.click(link);
    const dialog = await sheet(TERMS);
    fireEvent.keyDown(document.activeElement ?? dialog, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: TERMS })).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Dostęp Premium' })).toBeInTheDocument();
    expect(document.activeElement).toBe(link);
    // a second Escape now reaches the checkout
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('the Close button closes the sheet only, and focus returns to the opener (also when the browser never focused the link)', async () => {
    const { onOpenChange } = renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    const link = within(checkout()).getByRole('link', { name: 'Polityka prywatności' });
    expect(document.activeElement).not.toBe(link); // Safari: a click does not focus a link
    fireEvent.click(link);
    const dialog = await sheet(PRIVACY);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: PRIVACY })).toBeNull());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(link);
  });

  it('a press on the dimmed area closes the sheet only', async () => {
    const { onOpenChange } = renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    fireEvent.click(within(checkout()).getByRole('link', { name: 'Regulamin' }));
    const dialog = await sheet(TERMS);
    const backdrop = document.querySelector('[class*="backdrop"]') as HTMLElement;
    expect(backdrop).toBeTruthy();
    fireEvent.pointerDown(backdrop);
    fireEvent.mouseDown(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.mouseUp(backdrop);
    fireEvent.click(backdrop);
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Dostęp Premium' })).toBeInTheDocument();
  });

  it('keeps the checkout under it inert while open (so Tab and the screen reader stay in the sheet)', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    const parent = checkout();
    fireEvent.click(within(parent).getByRole('link', { name: 'Regulamin' }));
    const dialog = await sheet(TERMS);
    expect(parent).toHaveAttribute('data-base-ui-inert');
    expect(dialog).not.toHaveAttribute('data-base-ui-inert');
    // Focus moves into the sheet (its title) a moment after it mounts: wait for it instead of asserting at once (flaky under load).
    await waitFor(() => expect(document.activeElement && dialog.contains(document.activeElement)).toBe(true));
  });

  it('step 2: both footer links open their documents in the sheet', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    await toStep2();
    fireEvent.click(within(checkout()).getByRole('link', { name: 'Polityka prywatności' }));
    const privacy = await sheet(PRIVACY);
    expect(await within(privacy).findByText(/Administratorem Twoich danych osobowych jest/, {}, { timeout: 5000 })).toBeInTheDocument();
    fireEvent.click(within(privacy).getByRole('button', { name: 'Zamknij' }));
    await waitFor(() => expect(privacy).not.toBeInTheDocument());
    fireEvent.click(within(checkout()).getByRole('link', { name: 'Regulamin' }));
    await sheet(TERMS);
  });

  it('step 3: the consent links open the sheet and the checkout keeps its choices (option, ticked box)', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    fireEvent.click(within(checkout()).getByRole('radio', { name: /Dostęp na 30 dni/ }));
    await toStep3Cheaper();
    const terms = within(checkout()).getByRole('checkbox', { name: /Akceptuję/ }) as HTMLInputElement;
    fireEvent.click(terms);
    expect(terms.checked).toBe(true);

    // the label's own links: clicking a link inside a label must neither tick the box nor navigate
    fireEvent.click(within(checkout()).getByRole('link', { name: 'Politykę prywatności' }));
    const privacy = await sheet(PRIVACY);
    expect(terms.checked).toBe(true);
    fireEvent.click(within(privacy).getByRole('button', { name: 'Zamknij' }));
    await waitFor(() => expect(privacy).not.toBeInTheDocument());

    fireEvent.click(within(checkout()).getByRole('link', { name: 'Regulamin' })); // the consent label's link (one per step, no duplicate in the seller card)
    const passTerms = await sheet(TERMS);
    fireEvent.keyDown(document.activeElement ?? passTerms, { key: 'Escape' });
    await waitFor(() => expect(passTerms).not.toBeInTheDocument());

    // nothing was lost: still step 3, same product and price, the box still ticked, the other one untouched
    expect(within(checkout()).getByText('Krok 3 z 3')).toBeInTheDocument();
    expect(within(checkout()).getByRole('button', { name: N('Zapłać 14,99 zł') })).toBeInTheDocument();
    expect((within(checkout()).getByRole('checkbox', { name: /Akceptuję/ }) as HTMLInputElement).checked).toBe(true);
    expect((within(checkout()).getByRole('checkbox', { name: /Chcę dostępu od razu/ }) as HTMLInputElement).checked).toBe(false);
  });

  async function toStep3Cheaper() {
    fireEvent.click(within(checkout()).getByRole('button', { name: N('Dalej · 14,99 zł') }));
    await within(checkout()).findByRole('heading', { name: 'Metoda płatności' });
    fireEvent.click(within(checkout()).getByRole('button', { name: N('Dalej · 14,99 zł') }));
    await within(checkout()).findByRole('heading', { name: 'Płatność' });
  }

  it('each step has exactly one link to the Terms and none to the Premium Zone Terms draft; the seller card carries no link of its own', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    for (const step of [1, 2, 3]) {
      if (step === 2) await toStep2();
      if (step === 3) {
        fireEvent.click(within(checkout()).getByRole('button', { name: N('Dalej · 29,99 zł') }));
        await within(checkout()).findByRole('heading', { name: 'Płatność' });
      }
      expect(within(checkout()).getAllByRole('link', { name: 'Regulamin' })).toHaveLength(1);
      expect(checkout().querySelectorAll('a[href="/regulamin-premium"]')).toHaveLength(0);
      expect(checkout().querySelector('[data-seller-card] a')).toBeNull();
    }
  });

  it('opening another document while the sheet is open swaps it in the same sheet; closing returns to the FIRST opener', async () => {
    const { LegalSheetProvider } = await import('@/app/components/legal/LegalSheet');
    render(
      <LegalSheetProvider tx={txFor('pl')} language="pl" demo>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a plain anchor on purpose: the test checks how the sheet reacts to a native link */}
        <a href="/regulamin" onClick={(e) => e.preventDefault()}>x</a>
        <LegalLink doc="terms" language="pl">Link regulaminu</LegalLink>
        <LegalLink doc="privacy" language="pl">Link polityki</LegalLink>
      </LegalSheetProvider>,
    );
    const opener = screen.getByRole('link', { name: 'Link regulaminu' });
    fireEvent.click(opener);
    const dialog = await sheet(TERMS);
    fireEvent.click(screen.getByRole('link', { name: 'Link polityki', hidden: true }));
    expect(await within(dialog).findByRole('heading', { name: PRIVACY })).toBeInTheDocument();
    expect(await within(dialog).findByText(/Administratorem Twoich danych osobowych jest/, {}, { timeout: 5000 })).toBeInTheDocument();
    expect(document.activeElement).toBe(within(dialog).getByRole('heading', { name: PRIVACY }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(document.activeElement).toBe(opener);
  });

  it('keeps the page scroll locked after the sheet closes (the checkout under it still owns the lock)', async () => {
    renderCheckout();
    await screen.findByRole('dialog', { name: 'Dostęp Premium' });
    // jsdom 31 puts the lock on the body (jsdom 25: on the root); either one keeps the page from scrolling.
    const locked = () => [document.documentElement, document.body].some((el) => el.style.overflow === 'hidden' || el.style.overflowY === 'hidden' || /overflow(-y)?:\s*hidden/.test(el.getAttribute('style') ?? ''));
    expect(locked()).toBe(true);
    fireEvent.click(within(checkout()).getByRole('link', { name: 'Regulamin' }));
    const dialog = await sheet(TERMS);
    expect(locked()).toBe(true);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zamknij' }));
    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    expect(locked()).toBe(true);
  });

  describe('swipe down on the header (touch)', () => {
    class TestPointerEvent extends MouseEvent {
      pointerId: number;
      pointerType: string;
      isPrimary: boolean;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 1;
        this.pointerType = init.pointerType ?? 'touch';
        this.isPrimary = init.isPrimary ?? true;
      }
    }
    beforeEach(() => {
      vi.stubGlobal('PointerEvent', TestPointerEvent);
      // jsdom 31 validates pointer capture against real active pointers; these events are synthetic.
      vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation(() => {});
      vi.spyOn(HTMLElement.prototype, 'releasePointerCapture').mockImplementation(() => {});
    });

    const swipe = (head: Element, from: number, to: number) => {
      fireEvent.pointerDown(head, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientY: from });
      fireEvent.pointerMove(head, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientY: to });
      fireEvent.pointerUp(head, { pointerId: 7, pointerType: 'touch', isPrimary: true, clientY: to });
    };

    it('a long swipe closes the sheet only; a short one springs back', async () => {
      const { onOpenChange } = renderCheckout();
      await screen.findByRole('dialog', { name: 'Dostęp Premium' });
      fireEvent.click(within(checkout()).getByRole('link', { name: 'Regulamin' }));
      const dialog = await sheet(TERMS);
      const head = dialog.querySelector('[class*="head"]') as HTMLElement;
      swipe(head, 100, 140);
      expect(dialog).toBeInTheDocument();
      expect(dialog.style.transform).toBe('');
      swipe(head, 100, 260);
      await waitFor(() => expect(dialog).not.toBeInTheDocument());
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(screen.getByRole('dialog', { name: 'Dostęp Premium' })).toBeInTheDocument();
    });

    it('a mouse never starts a swipe, and the Close button is not a drag handle', async () => {
      renderCheckout();
      await screen.findByRole('dialog', { name: 'Dostęp Premium' });
      fireEvent.click(within(checkout()).getByRole('link', { name: 'Regulamin' }));
      const dialog = await sheet(TERMS);
      const head = dialog.querySelector('[class*="head"]') as HTMLElement;
      fireEvent.pointerDown(head, { pointerId: 3, pointerType: 'mouse', isPrimary: true, clientY: 0 });
      fireEvent.pointerUp(head, { pointerId: 3, pointerType: 'mouse', isPrimary: true, clientY: 400 });
      const close = within(dialog).getByRole('button', { name: 'Zamknij' });
      fireEvent.pointerDown(close, { pointerId: 4, pointerType: 'touch', isPrimary: true, clientY: 0 });
      fireEvent.pointerUp(close, { pointerId: 4, pointerType: 'touch', isPrimary: true, clientY: 400 });
      expect(dialog).toBeInTheDocument();
    });
  });
});

describe('LegalLink outside a legal sheet', () => {
  afterEach(cleanup);
  it('stays a plain link: real href, new tab, the click is not intercepted', () => {
    render(<LegalLink doc="terms" language="pl">Regulamin</LegalLink>);
    const link = screen.getByRole('link', { name: 'Regulamin' });
    expect(link).toHaveAttribute('href', expect.stringContaining('regulamin'));
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).not.toHaveAttribute('aria-haspopup');
    expect(fireEvent.click(link)).toBe(true);
  });
});

describe('legal documents inside the checkout: one mechanism, one source of text', () => {
  it('no component of the patron checkout links to a legal document page by hand any more', () => {
    const dir = 'app/components/premium-pass';
    const offenders = fs
      .readdirSync(path.join(process.cwd(), dir))
      .filter((file) => /\.tsx$/.test(file) && file !== 'PassTermsPage.tsx')
      .filter((file) => /getLocalizedHref\([^)]*"(passTerms|privacy|terms)"\)/.test(read(`${dir}/${file}`)));
    expect(offenders).toEqual([]);
  });

  it('the checkout wraps its popup content in the legal sheet provider, inside the dialog (so the dialogs nest)', () => {
    const source = read('app/components/premium-pass/PassCheckoutSheet.tsx');
    expect(source.indexOf('<DialogPrimitive.Popup')).toBeLessThan(source.indexOf('<LegalSheetProvider'));
    expect(source.indexOf('</LegalSheetProvider>')).toBeLessThan(source.indexOf('</DialogPrimitive.Popup>'));
    expect(source).not.toContain('DemoRibbon');
  });

  it('the page and the sheet render the same Premium Zone Terms component, and the sheet shows the existing Terms/Privacy components', () => {
    expect(read('app/components/premium-pass/PassTermsPage.tsx')).toContain('<PassTermsContent');
    const body = read('app/components/legal/LegalDocBody.tsx');
    expect(body).toContain('<PassTermsContent');
    for (const component of ['RegulaminContent', 'TermsContentEn', 'PolitykaContent', 'PrivacyContentEn']) expect(body).toContain(`<${component} />`);
    expect(read('app/components/premium-pass/PassTermsContent.tsx')).not.toContain('DemoRibbon');
    // the draft stays only for its own page: nothing in the checkout links to it
    const offenders = fs.readdirSync(path.join(process.cwd(), 'app/components/premium-pass')).filter((f) => /\.tsx$/.test(f) && /doc="passTerms"/.test(read(`app/components/premium-pass/${f}`)));
    expect(offenders).toEqual([]);
  });

  it('the sheet is full screen on every width, with a readable 760 px column and the 44 px Close; safe areas, contained scrolling, a higher layer than the checkout and reduced motion', () => {
    const css = read('app/components/legal/legal-sheet.module.css');
    expect(read('app/components/legal/LegalSheet.tsx')).toContain('render={<CloseButton />}');
    expect(read('components/ui/close-button.tsx')).toContain('h-11 w-11');
    expect(css).toMatch(/\.sheet\s*\{[^}]*inset:\s*0;[^}]*width:\s*100%;[^}]*height:\s*100dvh/);
    expect(css).toContain('760px');
    expect(css).toContain('env(safe-area-inset-top)');
    expect(css).toContain('env(safe-area-inset-bottom)');
    expect(css).toMatch(/\.body\s*\{[^}]*overscroll-behavior:\s*contain/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*transition:\s*none/);
    const z = (file: string, cls: string) => Number(new RegExp(`\\.${cls}\\s*\\{[^}]*z-index:\\s*(\\d+)`).exec(read(file))?.[1]);
    expect(z('app/components/legal/legal-sheet.module.css', 'sheet')).toBeGreaterThan(z('app/components/premium-pass/premium-pass.module.css', 'sheet'));
    expect(z('app/components/legal/legal-sheet.module.css', 'backdrop')).toBeGreaterThan(z('app/components/premium-pass/premium-pass.module.css', 'sheet'));
    expect(css).not.toMatch(/ribbon|repeating-linear-gradient/i); // no striped test bar
  });
});
