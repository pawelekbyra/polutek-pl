import { formatLegalDateEn } from '@/lib/legal/version';
import { TermsChapter, TermsParagraph, ContactLink, SiteLink, ExternalLink, ProviderBlock, OL, SUB_UL, SUB_OL, LEGAL_DOCS_NIP, LEGAL_DOCS_REGON } from './legal-shared';

/** Full Terms of Service body (English translation, no page chrome), used by the /en/terms page. */
export function TermsContentEn() {
  return (
    <div className="space-y-14">
      <TermsChapter nr="I" title="General provisions">
        <TermsParagraph nr={1} title="Who runs the Service">
          <ol className={OL}>
            <li>
              The website WWW.PAWELPERFECT.COM (the “Service”) is run by:
              <ProviderBlock registry={`NIP (tax ID) ${LEGAL_DOCS_NIP} · REGON (business ID) ${LEGAL_DOCS_REGON}`} />
              (the “Service Provider”).
            </li>
            <li>The Service Provider is also the seller of Premium.</li>
            <li>
              For any matter – questions, complaints, withdrawal from the contract, content notices, appeals – you can
              write to <ContactLink /> or by post to the address in point 1. This email address is also the point of
              contact for users and authorities (Articles 11 and 12 DSA). You can contact us in Polish or in English.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={2} title="Definitions">
          <ol className={OL}>
            <li>User – any person using the Service.</li>
            <li>Account – the User’s personal account in the Service.</li>
            <li>Content – videos, descriptions, thumbnails, comments and other material in the Service.</li>
            <li>
              Premium – paid access to Content marked as Premium for a set time (the “Premium Period”). Premium is a
              digital service.
            </li>
            <li>Premium Contract – the contract for Premium concluded online between the User and the Service Provider.</li>
            <li>Payment Operator – Stripe Payments Europe, Limited, based in Dublin (Ireland).</li>
            <li>
              Consumer – a natural person who concludes a contract not directly related to their business or
              professional activity.
            </li>
            <li>
              Entrepreneur with consumer rights – a natural person who concludes a contract related to their business
              activity, where the contract is not of a professional nature for them. They have the Consumer rights
              described in § 11 and § 12.
            </li>
            <li>DSA – Regulation (EU) 2022/2065 (the Digital Services Act).</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={3} title="Services">
          <ol className={OL}>
            <li>
              Free of charge, the Service Provider offers: browsing the Service and watching public Content, the
              Account, watching Content for signed-in users, commenting and notifications.
            </li>
            <li>For a fee, the Service Provider sells Premium.</li>
            <li>
              The contract for the free services is concluded when you start using the Service and, for the Account,
              when you register. It is concluded for an indefinite period.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="II" title="Account and use of the Service">
        <TermsParagraph nr={4} title="Technical requirements and security">
          <ol className={OL}>
            <li>
              To use the Service you need: a device with internet access, an up-to-date browser (Chrome, Edge, Firefox
              or Safari) with JavaScript and the necessary cookies enabled, and – to create an Account – an email
              address.
            </li>
            <li>
              Smooth video playback needs a connection of at least about 3 Mb/s. On a slower connection the picture
              quality is lowered automatically.
            </li>
            <li>
              Using the internet involves risks such as malware, phishing or Account takeover.{' '}
              <strong>The Service Provider never asks for your password or sign-in code</strong> – not by email, text
              message or phone.
            </li>
            <li>Unlawful content may not be posted in the Service.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={5} title="Account">
          <ol className={OL}>
            <li>The Account is free. Anyone aged 16 or over can create one.</li>
            <li>
              The User gives a real email address and protects access to the Account. If they suspect that someone
              else has access to it, they report it without delay.
            </li>
            <li>
              The Account is personal. It may not be shared with other people – including to share Premium.
            </li>
            <li>
              The User can delete the Account at any time in the settings or by email. If they have active Premium, the
              Service warns them that they will lose access to it once the Account is deleted.
            </li>
            <li>
              The Service Provider may terminate the contract for the free services:
              <ul className={SUB_UL}>
                <li>for important reasons, with 30 days’ notice (e.g. when it closes the Service);</li>
                <li>without notice – in the cases in § 15(4).</li>
              </ul>
              If the reason is not a breach of the Terms by the User, the Service Provider refunds a proportional part
              of the price for the unused Premium Period.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={6} title="Access to Content">
          <ol className={OL}>
            <li>
              Content is available at three levels: public – for everyone; “For signed-in users” – after signing in to
              the Account; “Premium” – with active Premium.
            </li>
            <li>Content may be watched only in the Service, for your own non-commercial use.</li>
            <li>
              The Service Provider takes care that the Service works without interruption. Where possible, it announces
              planned maintenance in advance.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="III" title="Premium">
        <TermsParagraph nr={7} title="Offer and prices">
          <ol className={OL}>
            <li>
              The Premium options and prices are shown in the Service at purchase. On the day these Terms take effect
              they are: 30 days – PLN 14.99; 3 calendar months – PLN 29.99.
            </li>
            <li>Prices are gross prices – they include all applicable taxes. There are no extra fees.</li>
            <li>
              <strong>Premium does not renew automatically.</strong> It is a one-time purchase for a set time, not a
              subscription. When the Premium Period ends, you can buy another one.
            </li>
            <li>When a price is reduced, the Service Provider also shows the lowest price from the 30 days before the reduction.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={8} title="Buying Premium">
          <ol className={OL}>
            <li>
              To buy Premium, the User: 1) signs in to the Account; 2) chooses the option and the currency; 3) reads the
              Service Provider’s details, the price, the Premium Period and the information on the right of withdrawal;
              4) accepts the Terms and the Privacy Policy; 5) decides whether to activate Premium right away (§ 11(3));
              6) clicks the “Buy and pay” button; 7) pays.
            </li>
            <li>The Premium Contract is concluded when the Payment Operator confirms the payment.</li>
            <li>
              The Service Provider immediately sends an email confirming the purchase. It contains: the Service
              Provider’s details; the order number, option, price and date; information on the right of withdrawal and
              a model withdrawal form; information on whether the User chose activation right away; a link to the Terms
              in the version in force on the day of purchase.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={9} title="Payments">
          <ol className={OL}>
            <li>
              Payments are handled by the Payment Operator. The available methods (e.g. card, BLIK, Apple Pay, Google
              Pay) are shown at purchase.
            </li>
            <li>Only the Payment Operator sees card details – the Service Provider does not receive them.</li>
            <li>
              The Service Provider sends proof of purchase by email. It issues an invoice on request made at purchase or
              by email.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={10} title="Using Premium">
          <ol className={OL}>
            <li>
              The Premium Period runs from activation. During it the User has access to all Content marked as Premium.
            </li>
            <li>
              The Service Provider ensures that Premium works as agreed for the whole Premium Period, including by
              providing the necessary updates.
            </li>
            <li>
              The Service Provider may add new Content. For a justified reason (e.g. legal, technical or at the request
              of a rights holder) it may also change or remove Content – at no cost to the User. If a change makes
              Premium significantly worse, the Service Provider informs the User by email in advance, and the User may,
              within 30 days of the change or of receiving the information (whichever is later), terminate the contract
              free of charge and get a refund for the unused Premium Period.
            </li>
            <li>
              If a failure of the Service prevents the use of Premium for more than 24 hours without a break, the Premium
              Period is automatically extended by the length of the failure. This does not limit the rights in § 12.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="IV" title="Withdrawal, complaints, disputes">
        <TermsParagraph nr={11} title="Withdrawal from the contract">
          <ol className={OL}>
            <li>
              A Consumer and an Entrepreneur with consumer rights may withdraw from the Premium Contract{' '}
              <strong>within 14 days of its conclusion</strong> – without giving a reason.
            </li>
            <li>
              It is enough to send a statement before this period ends: with the “Withdraw from the contract” option in
              the Account settings, by email or by post. You may use the model form from the purchase confirmation, but
              you do not have to. The Service Provider confirms receipt of the statement right away.
            </li>
            <li>
              Activation right away. At purchase the User decides when Premium should start:
              <ol className={SUB_OL}>
                <li>
                  right away – if they expressly ask for it. If they then withdraw from the contract, they pay only for
                  the days on which Premium was active and get the rest of the money back. Example: 30-day Premium for
                  PLN 14.99, withdrawal after 6 days – charge PLN 3.00, refund PLN 11.99;
                </li>
                <li>
                  after 14 days – if they do not ask for activation right away. Then{' '}
                  <strong>withdrawal is completely free of charge</strong>.
                </li>
              </ol>
            </li>
            <li>
              The Service Provider refunds the money <strong>within 14 days of receiving the statement</strong>, using
              the same payment method (unless the User agrees to another one, at no cost to them). After withdrawal,
              Premium ends.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={12} title="Complaints">
          <ol className={OL}>
            <li>
              You can make a complaint if Premium or the Service does not work as agreed – e.g. there is no access after
              payment, videos do not play, or there is a problem with the Account or a payment.
            </li>
            <li>
              If Premium does not work as agreed, the User may demand that the problem be fixed. If that is impossible
              or does not work – a price reduction, and if the problem is significant they may withdraw from the
              contract and get their money back.
            </li>
            <li>
              A complaint can be made by email or through a form in the Service. It helps to give the Account email
              address, a description of the problem and the solution you expect – this makes things easier but is not
              mandatory.
            </li>
            <li>
              The Service Provider replies by email <strong>within 14 days</strong>.{' '}
              <strong>No reply within this period means the complaint is accepted.</strong>
            </li>
            <li>These Terms do not limit the rights that the law gives the Consumer.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={13} title="Resolving disputes">
          <ol className={OL}>
            <li>
              A Consumer may use the free help of a municipal or district consumer ombudsman, a permanent consumer
              arbitration court at the Provincial Inspector of Trade Inspection, or mediation. More information:{' '}
              <ExternalLink href="https://www.uokik.gov.pl">www.uokik.gov.pl</ExternalLink>. Taking part in such
              proceedings is voluntary for both parties.
            </li>
            <li>Disputes are settled by the courts with jurisdiction under the general rules.</li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="V" title="Content and moderation">
        <TermsParagraph nr={14} title="What is not allowed">
          <ol className={OL}>
            <li>
              Comments and other User Content may not contain content that is: unlawful; infringing copyright or
              personal rights; inciting violence or hatred; pornographic; fraudulent (including spam and
              impersonation); disclosing other people’s personal data.
            </li>
            <li>
              It is also not allowed to: get around Premium protections; record, download or distribute Premium
              Content; share the Account; automatically collect data from the Service (scraping); disrupt the Service.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={15} title="Notices and appeals">
          <ol className={OL}>
            <li>
              Anyone – also without an Account – can report Content they consider unlawful: with the “Report” button or
              by email. The notice should contain: an explanation of why the Content is unlawful; the exact address
              (URL) of the Content; the name and email of the person reporting (not required for notices of offences
              against children); a statement that the notice is made in good faith.
            </li>
            <li>
              The Service Provider handles notices quickly, carefully and objectively, and informs the person reporting
              of its decision.
            </li>
            <li>
              If the Service Provider removes Content, restricts its visibility, or suspends or deletes an Account, it
              gives the reasons by email and explains how to appeal. An appeal can be made by email within 6 months – it
              is reviewed by a human. You can also use a certified out-of-court body (Article 21 DSA) or a court.
            </li>
            <li>
              For serious or persistent breaches of the Terms – in particular posting manifestly unlawful content,
              distributing Premium Content or sharing the Account – the Service Provider may suspend or delete the
              Account. It sends a warning first, unless a warning would be pointless.
            </li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={16} title="Copyright">
          <ol className={OL}>
            <li>
              The Content of the Service – including videos, marks, the look of the Service and the software – is
              protected by law. It belongs to the Service Provider or is used by it under a licence.
            </li>
            <li>
              Premium gives the User a personal, non-transferable right to watch Premium Content in the Service during
              the Premium Period.
            </li>
            <li>
              By posting a comment, the User agrees that the Service Provider may store and display it in the Service
              free of charge until the comment is deleted.
            </li>
          </ol>
        </TermsParagraph>
      </TermsChapter>

      <TermsChapter nr="VI" title="Final provisions">
        <TermsParagraph nr={17} title="Personal data">
          <p>
            The controller of personal data is the Service Provider. The details – including why and on what basis we
            process data, who we share it with, how long we keep it and what rights the User has (including the right
            to lodge a complaint with the President of UODO) – are in the Privacy Policy:{' '}
            <SiteLink href="/en/privacy-policy">www.pawelperfect.com/en/privacy-policy</SiteLink>.
          </p>
        </TermsParagraph>

        <TermsParagraph nr={18} title="Changes to the Terms">
          <ol className={OL}>
            <li>
              The Service Provider may change the Terms for an important reason, e.g. when the law or the features of
              the Service change, or when security, preventing abuse or a change in the Payment Operator’s rules
              requires it.
            </li>
            <li>
              The Service Provider announces a change by email and in the Service at least 15 days before it takes
              effect. A shorter period is possible only when the law or a sudden security threat requires it.
            </li>
            <li>Anyone who does not agree with the changes may delete their Account before they take effect.</li>
            <li>Premium bought earlier is governed by the Terms in the version in force on the day of purchase.</li>
          </ol>
        </TermsParagraph>

        <TermsParagraph nr={19} title="Governing law">
          <p>
            These Terms are governed by Polish law. A Consumer from another European Union country keeps the protection
            given by the mandatory laws of their country.
          </p>
        </TermsParagraph>

        <TermsParagraph nr={20} title="Final provisions">
          <ol className={OL}>
            <li>
              The Terms are available free of charge at{' '}
              <SiteLink href="/en/terms">www.pawelperfect.com/en/terms</SiteLink> – you can download, save and print
              them.
            </li>
            <li>If any provision turns out to be invalid, the others remain in force.</li>
            <li>These Terms are effective as of {formatLegalDateEn()}.</li>
          </ol>
        </TermsParagraph>
      </TermsChapter>
    </div>
  );
}
