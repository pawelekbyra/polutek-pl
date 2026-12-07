import { TECHNICAL_DATA_RETENTION_DAYS } from '@/lib/modules/privacy/domain/retention';
import { TELEMETRY_AGGREGATE_RETENTION_MONTHS, TELEMETRY_RAW_RETENTION_DAYS } from '@/lib/telemetry/retention';
import { LegalSection, ContactLink, ExternalLink, ProviderBlock, CookieName, PurposeRow, OL, TABLE, TH, LEGAL_DOCS_NIP, LEGAL_DOCS_REGON } from './legal-shared';

/** Full Privacy Policy body (English translation, no page chrome), used by the /en/privacy-policy page. */
export function PrivacyContentEn() {
  return (
    <div className="space-y-10">
      <LegalSection nr="1" title="Controller and contact">
        <p>
          The controller of your personal data is the Service Provider, which runs the website WWW.PAWELPERFECT.COM
          (the “Service”):
          <ProviderBlock registry={`NIP (tax ID) ${LEGAL_DOCS_NIP} · REGON (business ID) ${LEGAL_DOCS_REGON}`} />
        </p>
        <p>
          For any matter concerning personal data, write to <ContactLink /> or by post to the address above. The
          Service Provider has not appointed a data protection officer. Capitalised terms (e.g. Account, Premium) have
          the meaning given in the Terms.
        </p>
      </LegalSection>

      <LegalSection nr="2" title="What data and where it comes from">
        <p>The Service Provider processes only the data needed for the Service to work:</p>
        <ol className={OL}>
          <li>
            Account: email (you cannot create an Account without it), password (stored only as a cryptographic hash),
            nickname, avatar, language, two-step sign-in, passkeys (public key, identifier and device name; the private
            key stays on your device), the date you accepted the Terms. With Google sign-in – the email and identifier
            that Google provides.
          </li>
          <li>
            Activity: comments, reactions, channel subscriptions, notifications, content notices and viewing history
            (where you stopped a video). Your nickname, avatar and comments are public.
          </li>
          <li>
            Purchases and payments (Premium and tips): option, amount, currency, date, status, payment identifiers,
            Premium Period and the consents given at purchase. The Payment Operator (Stripe) also receives your email.
            The Service Provider does not receive card details.
          </li>
          <li>Correspondence: the messages you send to the Service Provider’s address, with your email address.</li>
          <li>
            Technical data: IP address, browser data (e.g. its type and operating system), sign-in times and the
            course of playback – recorded automatically when you use the Service.
          </li>
          <li>
            Service statistics: the page visited (without address parameters), the domain of the page you came from,
            country, device type, browser and operating system, page loading speed and video playback quality (start-up
            time, buffering, errors, parts watched). We do not store your IP address: we turn the IP address and
            browser data into a hash with a random value that we change and delete every day, so you cannot be
            recognised the next day. Statistics are not linked to your Account. When your browser sends a Global
            Privacy Control or Do Not Track signal, we collect no statistics; this is also a way to object.
          </li>
        </ol>
        <p>
          Sources of data: you (forms, comments, messages), your browser (technical data), Google (with Google sign-in)
          and the Payment Operator (payment status).
        </p>
      </LegalSection>

      <LegalSection nr="3" title="Why, on what basis and for how long">
        <p>The legal bases are in Article 6(1) GDPR:</p>
        <div className="overflow-x-auto">
          <table className={TABLE}>
            <thead>
              <tr>
                <th scope="col" className={TH}>Purpose</th>
                <th scope="col" className={TH}>Basis</th>
                <th scope="col" className={TH}>How long</th>
              </tr>
            </thead>
            <tbody>
              <PurposeRow
                purpose="Account, sign-in and use of the Service"
                basis="contract – the Terms (point (b))"
                period="until the Account is deleted; an Account with an unconfirmed email is deleted after 7 days; a sign-in session expires after 30 days"
              />
              <PurposeRow
                purpose="Comments, reactions, subscriptions and notifications"
                basis="contract (point (b))"
                period="until you delete them or the Account is deleted; the text of a deleted comment is erased after 30 days"
              />
              <PurposeRow
                purpose="Selling Premium, tips, purchase confirmations"
                basis="contract (point (b))"
                period="until the contract ends, then as below"
              />
              <PurposeRow
                purpose="Tax and accounting"
                basis="legal obligation (point (c))"
                period="5 years from the end of the year in which the tax obligation arose"
              />
              <PurposeRow
                purpose="Complaints, withdrawal from the contract, replies to messages"
                basis="contract and consumer-law obligations (points (b) and (c)); otherwise legitimate interest – replying to a message (point (f))"
                period="until the matter is resolved, then until claims are time-barred"
              />
              <PurposeRow
                purpose="Content notices, moderation and appeals (DSA)"
                basis="legal obligation (point (c))"
                period="until the matter is decided and the appeal period (6 months) has passed"
              />
              <PurposeRow
                purpose="Emails about new videos"
                basis="your consent (point (a)) – withdraw it with the link in every message"
                period="until you withdraw consent"
              />
              <PurposeRow
                purpose="Security, protection against abuse and bots, counting views, fixing errors"
                basis="legitimate interest – a secure, working Service (point (f))"
                period={`we erase IP addresses and browser data stored in our database after ${TECHNICAL_DATA_RETENTION_DAYS} days; security counters – one hour at most; uncounted playback sessions – after 30 days; technical server logs are overwritten automatically when they reach their size limit`}
              />
              <PurposeRow
                purpose="Service statistics"
                basis="legitimate interest – knowing how the Service works (point (f))"
                period={`statistics events – ${TELEMETRY_RAW_RETENTION_DAYS} days; daily summaries – ${TELEMETRY_AGGREGATE_RETENTION_MONTHS} months`}
              />
              <PurposeRow
                purpose="Backups"
                basis="legitimate interest – restoring the Service after a failure (point (f))"
                period="backups are deleted automatically after 30 days"
              />
              <PurposeRow
                purpose="Establishing, pursuing and defending claims"
                basis="legitimate interest (point (f))"
                period="until claims are time-barred"
              />
            </tbody>
          </table>
        </div>
        <p>
          When the Account is deleted, we erase sign-in data, avatar, consents and the text of your comments, remove
          your address from our mailing list, and anonymise your email and nickname. Expired sessions and email links
          are erased daily. Purchase and payment data are kept as long as tax law requires.
        </p>
      </LegalSection>

      <LegalSection nr="4" title="Who we share data with">
        <p>Data is processed on the Service Provider’s behalf (processors) by:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>Hetzner (Germany, Nuremberg): server, database, handling of incoming mail;</li>
          <li>
            Cloudflare: network and protection against attacks and bots (including Turnstile on forms), storage of
            videos, thumbnails and encrypted backups, receiving mail;
          </li>
          <li>Amazon Web Services (Amazon SES, Stockholm region in the EU): sending emails;</li>
          <li>Resend: sending emails as a fallback when the main provider cannot send;</li>
          <li>Google: an archive copy of messages sent to the Service Provider’s address (Gmail).</li>
        </ul>
        <p>
          Separate controllers are: Stripe and the operator of the payment method you choose (e.g. BLIK, Przelewy24,
          PayPal), and Google when you sign in with Google. Each of them processes data under its own privacy policy.
        </p>
        <p>
          Your nickname, avatar and comments are visible to everyone visiting the Service. Public authorities may also
          receive data when the law requires it. The Service Provider does not sell data.
        </p>
      </LegalSection>

      <LegalSection nr="5" title="Transfers outside the EEA">
        <p>
          Cloudflare, Amazon Web Services, Resend, Stripe and Google may transfer data to the USA. The basis is the
          European Commission’s adequacy decision (the Data Privacy Framework) – for companies that have joined it – or
          standard contractual clauses approved by the European Commission. We will send a copy of the safeguards on
          request sent to <ContactLink />.
        </p>
      </LegalSection>

      <LegalSection nr="6" title="Cookies and similar technologies">
        <p>
          The Service uses only cookies and browser storage needed for the features you use. That is why it does not
          ask for consent. There are no advertising or tracking cookies.
        </p>
        <ul className="list-disc space-y-1 pl-5">
          <li><CookieName>pp.*</CookieName>: sign-in, up to 30 days (remembering a device for two-step sign-in – 7 days, if you choose it);</li>
          <li><CookieName>app-language</CookieName>: language, one year;</li>
          <li>
            <CookieName>__stripe_mid</CookieName>, <CookieName>__stripe_sid</CookieName>: protecting payments from
            fraud, only after you open the payment window, up to one year (<CookieName>__stripe_sid</CookieName> – 30 minutes);
          </li>
          <li><CookieName>g_state</CookieName>: Google sign-in, after you open the sign-in window, up to one year;</li>
          <li>
            browser storage (localStorage and sessionStorage): your settings, e.g. muted sound, captions, playback
            quality and speed, where you stopped a video (without signing in, up to 30 videos), the payment method you
            chose last. They stay until you clear your browser data; session data disappears when you close the tab.
          </li>
        </ul>
        <p>Sign-in forms are protected by Cloudflare Turnstile, without cookies.</p>
        <p>The statistics described in section 2 work without cookies and without browser storage.</p>
        <p>You can delete or block cookies in your browser settings; without them you cannot sign in.</p>
      </LegalSection>

      <LegalSection nr="7" title="Your rights">
        <p>You have the right to:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>access your data and receive a copy;</li>
          <li>have your data corrected;</li>
          <li>have your data deleted;</li>
          <li>restriction of processing;</li>
          <li>data portability;</li>
          <li>object to processing based on legitimate interest (point (f));</li>
          <li>withdraw consent at any time – without affecting earlier processing;</li>
          <li>
            lodge a complaint with the President of the Personal Data Protection Office (UODO, ul. Stawki 2, 00-193
            Warszawa, Poland, <ExternalLink href="https://uodo.gov.pl">uodo.gov.pl</ExternalLink>).
          </li>
        </ul>
        <p>
          You can change Account data and delete the Account in the Account settings. For anything else, write to{' '}
          <ContactLink />. The Service Provider replies without undue delay, within one month at the latest.
        </p>
        <p>
          You can download a copy of your data in the account settings (“Download my data (JSON)”). The export covers up
          to the 10,000 most recent items of each activity category (including playback history, notifications and
          e-mail events); if you have more data, the file states that it was truncated — in that case write to us and we
          will provide the full data.
        </p>
      </LegalSection>

      <LegalSection nr="8" title="Do you have to provide data">
        <p>
          Providing data is voluntary. However, an email is needed to create an Account, and payment data to buy
          Premium; without them these contracts cannot be concluded. You can watch public Content without giving any
          data.
        </p>
      </LegalSection>

      <LegalSection nr="9" title="Profiling and automated decisions">
        <p>
          The Service Provider does not profile you and does not make decisions about you based solely on automated
          processing that have legal effects. Automatic safeguards (e.g. the sign-in attempt limit, Turnstile) may
          briefly stop suspicious activity; if this affects you, write to us – a human will look into it.
        </p>
      </LegalSection>

      <LegalSection nr="10" title="Security">
        <p>
          The connection to the Service is encrypted (HTTPS). Passwords are stored only as cryptographic hashes. When you
          set a password, we check whether it has leaked: only a fragment of the password’s hash goes to the Have I Been
          Pwned service, never the password itself. You can turn on two-step sign-in and passkeys. Backups are
          encrypted. Only people authorised by the Service Provider have access to the data, and the admin panel has extra protection.
        </p>
      </LegalSection>

      <LegalSection nr="11" title="Changes to the Policy">
        <p>We will announce changes to the Privacy Policy in the Service and update the date at the top of the page.</p>
      </LegalSection>
    </div>
  );
}
