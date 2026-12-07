import { formatLegalDateEn, formatLegalDatePl } from '@/lib/legal/version';

// The one public entry point of the legal documents (Terms and Privacy Policy, PL and EN). Each document is its own
// file (TermsPl.tsx, TermsEn.tsx, PrivacyPl.tsx, PrivacyEn.tsx); the shared blocks and the provider data are in
// legal-shared.tsx.
export { LEGAL_CONTACT_EMAIL, LegalSection } from './legal-shared';
export { RegulaminContent } from './TermsPl';
export { TermsContentEn } from './TermsEn';
export { PolitykaContent } from './PrivacyPl';
export { PrivacyContentEn } from './PrivacyEn';

/** Derived from LEGAL_DOCUMENTS_VERSION (lib/legal/version.ts): change the date there. */
export const LEGAL_EFFECTIVE_DATE = `Obowiązuje od ${formatLegalDatePl()} r.`;
export const LEGAL_EFFECTIVE_DATE_EN = `Effective as of ${formatLegalDateEn()}.`;
