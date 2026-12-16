// The seller (docs/architecture/patron-zone.md).
// The seller of the Premium checkout AND the owner of the service / data controller, the ONE place to edit its data (owner
// decision 2026-12-16: POLUTEK MEDIA LLC, Wyoming, no street address). Used by the Terms and the Privacy Policy
// (app/components/legal), the checkout (app/components/premium-pass/pass-copy.ts), the purchase-confirmation email and
// the footer of every automatic email. The NBSPs keep the name on one line.
//
// THE COMPANY DATA BELOW ARE PLACEHOLDERS: the company is not registered yet, Filing ID and EIN are zeros. LIVE Premium
// sales stay closed (SELLER_INCOMPLETE in payments-mode.ts) because NEXT_PUBLIC_SELLER_NIP is unset. That guard is
// written for a Polish NIP: rework it for the LLC's real data before real sales, do not set a NIP to get past it.
export const SELLER_NAME = "POLUTEK\u00a0MEDIA\u00a0LLC";

/** Where the company is registered. No street address (owner decision). */
export const SELLER_ADDRESS = "Wyoming, USA";

export const SELLER_NIP = "0000000000";
export const SELLER_FILING_ID = "0000-000000000";
export const SELLER_EIN = "00-0000000";

export type SellerField = "nip";

export interface SellerRegistry {
  nip: string | null;
  address: string;
}

const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

/** A Polish NIP (10 digits, mod-11 checksum, not all zeros) normalised to digits only, or null when empty or invalid. */
export function parseNip(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[\s-]/g, "");
  // All zeros pass the checksum (0 mod 11 = 0), so they are rejected explicitly: they are the placeholder SELLER_NIP.
  if (!/^\d{10}$/.test(digits) || /^0+$/.test(digits)) return null;
  const sum = NIP_WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(digits[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(digits[9]) ? digits : null;
}

/**
 * The VALID registry numbers in force (null while missing or a placeholder): this is what the LIVE sales guard reads.
 * Without an argument it reads literal `process.env.NEXT_PUBLIC_*` references on purpose (the build inlines them, so the
 * browser and the standalone server get them too); with an env object (tests, pure callers) it reads that object. An unset
 * variable falls back to the constant above. The address is always the constant SELLER_ADDRESS.
 */
export function getSellerRegistry(env?: Readonly<Record<string, string | undefined>>): SellerRegistry {
  const nip = env ? env.NEXT_PUBLIC_SELLER_NIP : process.env.NEXT_PUBLIC_SELLER_NIP;
  return { nip: parseNip(nip || SELLER_NIP), address: SELLER_ADDRESS };
}

/** Which registry numbers are still missing (or invalid). Empty = the seller can be named in full. */
export function missingSellerFields(registry: Pick<SellerRegistry, "nip"> = getSellerRegistry()): SellerField[] {
  return (["nip"] as const).filter((field) => !registry[field]);
}

export function isSellerComplete(registry: Pick<SellerRegistry, "nip"> = getSellerRegistry()): boolean {
  return missingSellerFields(registry).length === 0;
}

/** The register data published besides the name (placeholders until the LLC exists). Text only, never the sales guard. */
export function sellerCompanyData() {
  return {
    filingId: SELLER_FILING_ID,
    ein: SELLER_EIN,
  };
}

/** The seller in one line for durable records (purchase confirmation, email footer): name, address, then the registry data. */
export function sellerIdentityLine(registry: SellerRegistry = getSellerRegistry()): string {
  const data = sellerCompanyData();
  return [
    SELLER_NAME,
    registry.address,
    `Wyoming Filing ID ${data.filingId}`,
    `EIN ${data.ein}`,
  ].join(", ");
}
