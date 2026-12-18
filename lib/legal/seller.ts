// The seller (docs/architecture/patron-zone.md).
// The seller of the Premium checkout AND the owner of the service / data controller, the ONE place to edit its data (owner
// decision 2026-12-18: POLUTEK MEDIA P.S.A., ul. Złota 7/28; before that Polutek sp. z o.o. and Paweł Perfect, a JDG). NOTE: the registered data of a real P.S.A. (KRS, court, share capital)
// are NOT in the Terms and the Privacy Policy yet, only the name, address, NIP and REGON; the KRS variant is in git history (#2225). Used by the Terms and the Privacy Policy (app/components/legal), the checkout
// (app/components/premium-pass/pass-copy.ts), the purchase-confirmation email and the footer of every automatic email.
// The NBSPs keep the name on one line.
//
// THE COMPANY DATA BELOW ARE NOT REAL YET: NIP and REGON are zeros (owner: zeros rather than visible placeholders).
// Replace them here with the data from CEIDG. Zeros never count as a NIP (parseNip), so the seller stays "incomplete":
// the receipt and the Premium summary keep the "(demo data)" suffix and LIVE Premium sales stay closed
// (SELLER_INCOMPLETE in payments-mode.ts). The build-time variable NEXT_PUBLIC_SELLER_NIP (build.env, inlined by
// next.config.mjs, so a change needs a new image) overrides SELLER_NIP when set; an INVALID value counts as missing.
// Before real sales a lawyer confirms the name and the registry data (KRS extract).
export const SELLER_NAME = "POLUTEK\u00a0MEDIA\u00a0P.S.A.";

/** The registered office and the address of the seller. */
export const SELLER_ADDRESS = "ul. Złota 7/28, 00-019 Warszawa";

export const SELLER_NIP = "0000000000";
export const SELLER_REGON = "000000000";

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

/**
 * The register data published besides the name and address (a lawyer confirms the set before real sales): NIP and REGON.
 * Used for the TEXT of documents and emails, so a missing number shows the placeholder zeros; never use it to decide
 * whether the seller is complete (that is getSellerRegistry/isSellerComplete).
 */
export function sellerCompanyData(registry: Pick<SellerRegistry, "nip"> = getSellerRegistry()) {
  return {
    nip: registry.nip ?? SELLER_NIP,
    regon: SELLER_REGON,
  };
}

/** The seller in one line for durable records (purchase confirmation, email footer): name, address, then the registry data. */
export function sellerIdentityLine(registry: SellerRegistry = getSellerRegistry()): string {
  const data = sellerCompanyData(registry);
  return [
    SELLER_NAME,
    registry.address,
    `NIP ${data.nip}`,
    `REGON ${data.regon}`,
  ].join(", ");
}
