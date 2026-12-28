export const SYSTEM_TEMPLATE_SLUGS = [
  'welcome-email',
  'become-patron',
  'thank-you-donation',
  'password-changed',
  'account-deleted',
  'account-deletion-scheduled',
  'verify-email',
  'reset-password',
  'change-email-confirm',
  'change-email-verify',
  'email-changed',
] as const;

export type SystemTemplateSlug = typeof SYSTEM_TEMPLATE_SLUGS[number];

const BASE_STYLE = `
  font-family: Georgia, 'Times New Roman', serif;
  color: #1a1a1a;
  background-color: #FDFBF7;
  max-width: 600px;
  margin: 0 auto;
  padding: 48px 40px;
  line-height: 1.7;
  border: 1px solid #d4c9b0;
`.trim().replace(/\n\s+/g, ' ');

// No text-transform: an all-caps headline and button are a spam signal (the Hotmail Junk incident,
// 2026-10-02, docs/operations/EMAIL_DELIVERABILITY.md).
const HEADER_STYLE = `
  font-size: 26px;
  font-weight: bold;
  border-bottom: 2px solid #1a1a1a;
  padding-bottom: 16px;
  margin-top: 0;
  margin-bottom: 24px;
`.trim().replace(/\n\s+/g, ' ');

const FOOTER_STYLE = `
  font-size: 12px;
  color: #888;
  border-top: 1px solid #d4c9b0;
  padding-top: 20px;
  margin-top: 40px;
`.trim().replace(/\n\s+/g, ' ');

const BUTTON_STYLE = `
  display: inline-block;
  background-color: #FFEA00;
  color: #1a1a1a;
  text-decoration: none;
  font-weight: bold;
  font-family: Georgia, serif;
  font-size: 14px;
  padding: 12px 32px;
  border: 2px solid #1a1a1a;
  margin: 20px 0;
`.trim().replace(/\n\s+/g, ' ');

const HIGHLIGHT_BOX_STYLE = `
  background-color: #FFEA00;
  border: 1px solid #1a1a1a;
  padding: 20px 24px;
  margin: 24px 0;
`.trim().replace(/\n\s+/g, ' ');

const INFO_BOX_STYLE = `
  background-color: #f5f0e8;
  border-left: 3px solid #1a1a1a;
  padding: 16px 20px;
  margin: 24px 0;
  font-size: 14px;
`.trim().replace(/\n\s+/g, ' ');

export const EMAIL_DEFAULTS: Record<SystemTemplateSlug, { subject: string; html: string; subjectEn: string; htmlEn: string }> = {
  'welcome-email': {
    // No user-chosen nickname in a subject (it can be anything) and no exclamation marks.
    subject: 'Witaj w {{brandName}}',
    subjectEn: 'Welcome to {{brandName}}',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Witaj, {{firstName}}!</h1>

  <p style="font-size: 16px;">Cieszę się, że tu jesteś. Właśnie dołączyłeś/-aś do społeczności <strong>{{brandName}}</strong> — miejsca, gdzie tworzę niezależne treści wideo dla ludzi takich jak Ty.</p>

  <div style="${INFO_BOX_STYLE}">
    <strong>Co masz teraz dostępne:</strong><br/>
    ✓ Filmy publiczne i filmy dla zalogowanych — bez opłat<br/>
    ✓ Komentowanie i reagowanie na filmy
  </div>

  <a href="{{appUrl}}" style="${BUTTON_STYLE}">Przejdź do {{brandName}} →</a>

  <p style="font-size: 14px; color: #555;">Jeśli masz pytania lub cokolwiek nie działa, odpowiedz bezpośrednio na tego maila.</p>

  <p style="${FOOTER_STYLE}">
    Ten email został wysłany na adres {{email}} po założeniu konta w {{brandName}}.<br/>
    <a href="{{preferencesLink}}" style="color: #888;">Wypisz się z e-maili o nowych treściach</a>
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Welcome, {{firstName}}!</h1>

  <p style="font-size: 16px;">I'm glad you're here. You've just joined the <strong>{{brandName}}</strong> community — a place where I create independent video content for people like you.</p>

  <div style="${INFO_BOX_STYLE}">
    <strong>What you have access to now:</strong><br/>
    ✓ Public videos and videos for signed-in viewers — free of charge<br/>
    ✓ Commenting and reacting to videos
  </div>

  <a href="{{appUrl}}" style="${BUTTON_STYLE}">Go to {{brandName}} →</a>

  <p style="font-size: 14px; color: #555;">If you have any questions or something isn't working, reply directly to this email.</p>

  <p style="${FOOTER_STYLE}">
    This email was sent to {{email}} after creating an account at {{brandName}}.<br/>
    <a href="{{preferencesLink}}" style="color: #888;">Unsubscribe from new-content emails</a>
  </p>
</div>`,
  },

  'become-patron': {
    subject: 'Dziękuję za wsparcie',
    subjectEn: 'Thank you for your support',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Dziękuję, {{firstName}}!</h1>

  <p style="font-size: 16px;">Twoje wsparcie dotarło. To dla mnie wiele znaczy i pozwala kontynuować tworzenie niezależnych treści.</p>

  <div style="${HIGHLIGHT_BOX_STYLE}">
    <strong style="font-size: 18px;">Napiwek: {{amount}} {{currency}}</strong><br/>
    <span style="font-size: 13px; opacity: 0.7;">Otrzymano i zaksięgowano</span>
  </div>

  <p style="font-size: 14px; color: #555;">Wsparcie jest dobrowolnym napiwkiem i niczego nie odblokowuje — wszystkie filmy są dostępne dla każdego zalogowanego. Po prostu dziękuję.</p>

  <a href="{{appUrl}}" style="${BUTTON_STYLE}">Wróć do {{brandName}} →</a>

  <p style="${FOOTER_STYLE}">
    Ten email dotyczył transakcji na koncie {{email}} w {{brandName}}.
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Thank you, {{firstName}}!</h1>

  <p style="font-size: 16px;">Your support has arrived. It means a lot to me and helps me continue creating independent content.</p>

  <div style="${HIGHLIGHT_BOX_STYLE}">
    <strong style="font-size: 18px;">Tip: {{amount}} {{currency}}</strong><br/>
    <span style="font-size: 13px; opacity: 0.7;">Received and recorded</span>
  </div>

  <p style="font-size: 14px; color: #555;">Your support is a voluntary tip and unlocks nothing — every video is available to anyone who signs in. Simply: thank you.</p>

  <a href="{{appUrl}}" style="${BUTTON_STYLE}">Back to {{brandName}} →</a>

  <p style="${FOOTER_STYLE}">
    This email relates to a transaction on account {{email}} at {{brandName}}.
  </p>
</div>`,
  },

  'thank-you-donation': {
    subject: 'Dziękuję za wsparcie',
    subjectEn: 'Thank you for your support',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Wielkie dzięki, {{firstName}}!</h1>

  <p style="font-size: 16px;">Otrzymałem Twój napiwek. Każde wsparcie pozwala mi inwestować czas w tworzenie kolejnych materiałów.</p>

  <div style="${HIGHLIGHT_BOX_STYLE}">
    <strong style="font-size: 18px;">Napiwek: {{amount}} {{currency}}</strong><br/>
    <span style="font-size: 13px; opacity: 0.7;">Otrzymano i zaksięgowano</span>
  </div>

  <a href="{{appUrl}}" style="${BUTTON_STYLE}">Wróć do {{brandName}} →</a>

  <p style="${FOOTER_STYLE}">
    Ten email dotyczył transakcji na koncie {{email}} w {{brandName}}.
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Big thanks, {{firstName}}!</h1>

  <p style="font-size: 16px;">I received your tip. Every bit of support allows me to invest time in creating more content.</p>

  <div style="${HIGHLIGHT_BOX_STYLE}">
    <strong style="font-size: 18px;">Tip: {{amount}} {{currency}}</strong><br/>
    <span style="font-size: 13px; opacity: 0.7;">Received and recorded</span>
  </div>

  <a href="{{appUrl}}" style="${BUTTON_STYLE}">Back to {{brandName}} →</a>

  <p style="${FOOTER_STYLE}">
    This email relates to a transaction on account {{email}} at {{brandName}}.
  </p>
</div>`,
  },

  'password-changed': {
    subject: 'Hasło zostało zmienione',
    subjectEn: 'Your password was changed',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Hasło zmienione</h1>

  <p style="font-size: 16px;">Twoje hasło do konta <strong>{{brandName}}</strong> zostało właśnie zaktualizowane.</p>

  <div style="${INFO_BOX_STYLE}">
    <strong>Jeśli to nie Ty zmieniłeś/-aś hasło:</strong><br/>
    Skontaktuj się z nami niezwłocznie, odpowiadając na tego maila.
  </div>

  <p style="font-size: 14px; color: #555;">Jeśli to Ty zainicjowałeś/-aś zmianę, możesz zignorować tę wiadomość. Twoje konto jest bezpieczne.</p>

  <p style="${FOOTER_STYLE}">
    Ten email wysłano na {{email}} w związku ze zmianą hasła w {{brandName}}.
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Password changed</h1>

  <p style="font-size: 16px;">Your password for your <strong>{{brandName}}</strong> account has just been updated.</p>

  <div style="${INFO_BOX_STYLE}">
    <strong>If you didn't change your password:</strong><br/>
    Contact us immediately by replying to this email.
  </div>

  <p style="font-size: 14px; color: #555;">If you initiated this change, you can safely ignore this message. Your account is secure.</p>

  <p style="${FOOTER_STYLE}">
    This email was sent to {{email}} in connection with a password change at {{brandName}}.
  </p>
</div>`,
  },

  'account-deleted': {
    subject: 'Konto zostało usunięte',
    subjectEn: 'Your account was deleted',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Twoje konto zostało usunięte</h1>

  <p style="font-size: 16px;">Zgodnie z Twoją prośbą usunęliśmy Twoje konto w <strong>{{brandName}}</strong>. Nie da się już na nie zalogować.</p>

  <div style="${INFO_BOX_STYLE}">
    Co się stało:<br/>
    ✓ Usunęliśmy adres e-mail, pseudonim i zdjęcie profilu<br/>
    ✓ Usunęliśmy subskrypcję oraz zgody i ustawienia e-mail<br/>
    ✓ Usunęliśmy treść komentarzy, reakcje, ulubione i historię oglądania<br/>
    ✓ Dane o wpłatach przechowujemy tak długo, jak wymagają tego przepisy (szczegóły w Polityce prywatności)
  </div>

  <p style="font-size: 14px; color: #555;">Jeśli usunąłeś/-aś konto przez pomyłkę lub masz pytania, odpowiedz na tego maila w ciągu 30 dni.</p>

  <p style="${FOOTER_STYLE}">
    Ten email jest jedynym potwierdzeniem usunięcia konta w {{brandName}}.
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Your account has been deleted</h1>

  <p style="font-size: 16px;">As requested, we deleted your <strong>{{brandName}}</strong> account. It can no longer be signed in to.</p>

  <div style="${INFO_BOX_STYLE}">
    What happened:<br/>
    ✓ We removed your email address, nickname and profile picture<br/>
    ✓ We removed your subscription and your email consents and settings<br/>
    ✓ We removed the text of your comments, your reactions, favourites and watch history<br/>
    ✓ Payment records are kept for as long as the law requires (details in the Privacy Policy)
  </div>

  <p style="font-size: 14px; color: #555;">If you deleted your account by mistake or have questions, reply to this email within 30 days.</p>

  <p style="${FOOTER_STYLE}">
    This email is the sole confirmation of account deletion at {{brandName}}.
  </p>
</div>`,
  },
  'account-deletion-scheduled': {
    subject: 'Konto i kanał zostaną usunięte {{deleteAfterDate}}',
    subjectEn: 'Your account and channel will be deleted on {{deleteAfterDate}}',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Usuwamy Twoje konto i kanał</h1>

  <p style="font-size: 16px;">Zgodnie z Twoją prośbą usuwamy Twoje konto w <strong>{{brandName}}</strong>. Ponieważ masz kanał, dajemy Ci 30 dni na zmianę zdania.</p>

  <div style="${INFO_BOX_STYLE}">
    Co się dzieje teraz:<br/>
    ✓ Kanał i jego filmy są już niewidoczne dla innych<br/>
    ✓ Wylogowaliśmy Cię ze wszystkich urządzeń<br/>
    ✓ <strong>{{deleteAfterDate}}</strong> trwale usuniemy kanał, filmy i konto
  </div>

  <p style="font-size: 16px;"><strong>Zmieniłeś/-aś zdanie?</strong> Zaloguj się przed {{deleteAfterDate}}. Samo zalogowanie anuluje usunięcie i przywraca konto oraz kanał w takim stanie, w jakim były.</p>

  <p style="font-size: 14px; color: #555;">Dane o wpłatach przechowujemy tak długo, jak wymagają tego przepisy (szczegóły w Polityce prywatności).</p>

  <p style="${FOOTER_STYLE}">
    Ten email wysłaliśmy, bo ktoś z dostępem do Twojego konta poprosił o jego usunięcie.
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">We are deleting your account and channel</h1>

  <p style="font-size: 16px;">As requested, we are deleting your <strong>{{brandName}}</strong> account. Because you have a channel, you have 30 days to change your mind.</p>

  <div style="${INFO_BOX_STYLE}">
    What happens now:<br/>
    ✓ Your channel and its videos are already hidden from everyone else<br/>
    ✓ You were signed out on every device<br/>
    ✓ On <strong>{{deleteAfterDate}}</strong> we permanently delete the channel, its videos and the account
  </div>

  <p style="font-size: 16px;"><strong>Changed your mind?</strong> Sign in before {{deleteAfterDate}}. Signing in cancels the deletion and brings the account and the channel back exactly as they were.</p>

  <p style="font-size: 14px; color: #555;">Payment records are kept for as long as the law requires (details in the Privacy Policy).</p>

  <p style="${FOOTER_STYLE}">
    We sent this email because someone with access to your account asked to delete it.
  </p>
</div>`,
  },
  'verify-email': {
    subject: 'Potwierdź swój adres e-mail',
    subjectEn: 'Confirm your email address',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Potwierdź e-mail</h1>

  <p style="font-size: 16px;">Kliknij przycisk, aby potwierdzić adres {{email}} i aktywować konto w <strong>{{brandName}}</strong>. Link działa przez godzinę.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Potwierdzam e-mail →</a>

  <p style="font-size: 14px; color: #555;">Jeśli to nie Ty zakładałeś/-aś konto, zignoruj tę wiadomość.</p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Confirm your email</h1>

  <p style="font-size: 16px;">Click the button to confirm {{email}} and activate your <strong>{{brandName}}</strong> account. The link is valid for one hour.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Confirm email →</a>

  <p style="font-size: 14px; color: #555;">If you did not create an account, you can ignore this message.</p>
</div>`,
  },

  'reset-password': {
    subject: 'Ustaw nowe hasło',
    subjectEn: 'Reset your password',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Reset hasła</h1>

  <p style="font-size: 16px;">Otrzymaliśmy prośbę o ustawienie nowego hasła do konta <strong>{{brandName}}</strong> ({{email}}). Link działa przez godzinę.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Ustaw nowe hasło →</a>

  <p style="font-size: 14px; color: #555;">Jeśli to nie Ty prosiłeś/-aś o reset, zignoruj tę wiadomość — Twoje hasło się nie zmieni.</p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Reset your password</h1>

  <p style="font-size: 16px;">We received a request to set a new password for your <strong>{{brandName}}</strong> account ({{email}}). The link is valid for one hour.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Set a new password →</a>

  <p style="font-size: 14px; color: #555;">If you did not request this, ignore this message — your password will not change.</p>
</div>`,
  },

  // E-mail change, step 1: sent to the CURRENT address, which must approve the change.
  'change-email-confirm': {
    subject: 'Potwierdź zmianę adresu e-mail',
    subjectEn: 'Approve your email address change',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Zmiana adresu e-mail</h1>

  <p style="font-size: 16px;">Ktoś (najpewniej Ty) chce zmienić adres e-mail konta <strong>{{brandName}}</strong> z {{email}} na <strong>{{newEmail}}</strong>. Link działa przez godzinę.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Zatwierdzam zmianę →</a>

  <div style="${INFO_BOX_STYLE}">
    <strong>Jeśli to nie Ty:</strong><br/>
    Nie klikaj w link, adres się nie zmieni. Zmień hasło i wyloguj pozostałe urządzenia w ustawieniach konta.
  </div>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Email address change</h1>

  <p style="font-size: 16px;">Someone (most likely you) wants to change the email address of your <strong>{{brandName}}</strong> account from {{email}} to <strong>{{newEmail}}</strong>. The link is valid for one hour.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Approve the change →</a>

  <div style="${INFO_BOX_STYLE}">
    <strong>If this wasn't you:</strong><br/>
    Don't click the link and the address stays the same. Change your password and sign out other devices in your account settings.
  </div>
</div>`,
  },

  // E-mail change, step 2: sent to the NEW address after the current one approved.
  'change-email-verify': {
    subject: 'Potwierdź nowy adres e-mail',
    subjectEn: 'Confirm your new email address',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Nowy adres e-mail</h1>

  <p style="font-size: 16px;">Kliknij przycisk, aby ustawić {{email}} jako adres konta w <strong>{{brandName}}</strong>. Link działa przez godzinę.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Potwierdzam nowy adres →</a>

  <p style="font-size: 14px; color: #555;">Jeśli to nie Ty zmieniałeś/-aś adres, zignoruj tę wiadomość.</p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">New email address</h1>

  <p style="font-size: 16px;">Click the button to make {{email}} the address of your <strong>{{brandName}}</strong> account. The link is valid for one hour.</p>

  <a href="{{actionUrl}}" style="${BUTTON_STYLE}">Confirm the new address →</a>

  <p style="font-size: 14px; color: #555;">If you did not change your address, you can ignore this message.</p>
</div>`,
  },

  // E-mail change done: notice to the OLD address.
  'email-changed': {
    subject: 'Adres e-mail konta został zmieniony',
    subjectEn: 'Your account email address was changed',
    html: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Adres e-mail zmieniony</h1>

  <p style="font-size: 16px;">Adres e-mail konta <strong>{{brandName}}</strong> zmienił się z {{email}} na <strong>{{newEmail}}</strong>.</p>

  <div style="${INFO_BOX_STYLE}">
    <strong>Jeśli to nie Ty:</strong><br/>
    Odpowiedz na tę wiadomość jak najszybciej, pomożemy odzyskać konto.
  </div>

  <p style="${FOOTER_STYLE}">
    Ten email wysłano na {{email}} w związku ze zmianą adresu e-mail w {{brandName}}.
  </p>
</div>`,
    htmlEn: `<div style="${BASE_STYLE}">
  <h1 style="${HEADER_STYLE}">Email address changed</h1>

  <p style="font-size: 16px;">The email address of your <strong>{{brandName}}</strong> account changed from {{email}} to <strong>{{newEmail}}</strong>.</p>

  <div style="${INFO_BOX_STYLE}">
    <strong>If this wasn't you:</strong><br/>
    Reply to this email as soon as possible and we will help you recover the account.
  </div>

  <p style="${FOOTER_STYLE}">
    This email was sent to {{email}} in connection with an email address change at {{brandName}}.
  </p>
</div>`,
  },

};
