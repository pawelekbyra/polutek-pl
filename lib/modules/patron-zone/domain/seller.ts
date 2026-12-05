// patron zone (docs/architecture/patron-zone.md)
// The seller of the Premium checkout, the ONE place to edit it (owner decision 2026-12-05: Paweł Perfect P.S.A., the same
// entity the Terms and the Privacy Policy name as the owner of the service and the data controller, app/components/legal/LegalDocs.tsx).
// The NBSPs keep the name on one line. Imported by the checkout copy (app/components/premium-pass/pass-copy.ts) and by the
// purchase-confirmation email use case.
//
// The registered office is known (owner, 2026-12-05) and is a constant here. NIP and KRS are NOT in the repository on
// purpose: nobody may invent them. They come from build-time variables (build.env, inlined by next.config.mjs for the
// server and the browser alike, so a change needs a new image):
//   NEXT_PUBLIC_SELLER_NIP  10 digits with a valid checksum (dashes/spaces allowed, e.g. 123-456-32-18)
//   NEXT_PUBLIC_SELLER_KRS  10 digits (leading zeros included, e.g. 0000123456)
// An empty or INVALID value counts as missing (never shown). While either is missing the seller is "incomplete": the
// receipt and the Premium terms keep the "(demo data)" suffix, LIVE Premium sales stay closed (SELLER_INCOMPLETE in
// payments-mode.ts), and `missingSellerFields()` says what to fill in.
export const SELLER_NAME = "Paweł Perfect P.S.A.";

/** The registered office (siedziba) of the seller, as the owner gave it. Keep it identical to LegalDocs.tsx (a test checks). */
export const SELLER_ADDRESS = "ul. Złota 7/28, 00-019 Warszawa";

export type SellerField = "nip" | "krs";

export interface SellerRegistry {
  nip: string | null;
  krs: string | null;
  address: string;
}

const NIP_WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

/** A Polish NIP (10 digits, mod-11 checksum) normalised to digits only, or null when empty or invalid. */
export function parseNip(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d{10}$/.test(digits)) return null;
  const sum = NIP_WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(digits[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(digits[9]) ? digits : null;
}

/** A KRS number (exactly 10 digits, not all zeros), or null when empty or invalid. */
export function parseKrs(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\s/g, "");
  return /^\d{10}$/.test(digits) && !/^0+$/.test(digits) ? digits : null;
}

/**
 * The registry data in force. Without an argument it reads literal `process.env.NEXT_PUBLIC_*` references on purpose (the
 * build inlines them, so the browser and the standalone server get them too); with an env object (tests, pure callers) it
 * reads that object. The address is always the constant SELLER_ADDRESS.
 */
export function getSellerRegistry(env?: Readonly<Record<string, string | undefined>>): SellerRegistry {
  if (env) {
    return { nip: parseNip(env.NEXT_PUBLIC_SELLER_NIP), krs: parseKrs(env.NEXT_PUBLIC_SELLER_KRS), address: SELLER_ADDRESS };
  }
  return {
    nip: parseNip(process.env.NEXT_PUBLIC_SELLER_NIP),
    krs: parseKrs(process.env.NEXT_PUBLIC_SELLER_KRS),
    address: SELLER_ADDRESS,
  };
}

/** Which registry numbers are still missing (or invalid). Empty = the seller can be named in full. */
export function missingSellerFields(registry: Pick<SellerRegistry, "nip" | "krs"> = getSellerRegistry()): SellerField[] {
  return (["nip", "krs"] as const).filter((field) => !registry[field]);
}

export function isSellerComplete(registry: Pick<SellerRegistry, "nip" | "krs"> = getSellerRegistry()): boolean {
  return missingSellerFields(registry).length === 0;
}

/**
 * The seller in one line for durable records (the purchase-confirmation email): the name, the registered office, then the
 * registry numbers that are configured, e.g. "Paweł Perfect P.S.A., ul. Złota 7/28, 00-019 Warszawa, NIP …, KRS …".
 * NIP and KRS are Polish register names and stay as they are in both languages.
 */
export function sellerIdentityLine(registry: SellerRegistry = getSellerRegistry()): string {
  return [
    SELLER_NAME,
    registry.address,
    registry.nip ? `NIP ${registry.nip}` : null,
    registry.krs ? `KRS ${registry.krs}` : null,
  ].filter((part): part is string => Boolean(part)).join(", ");
}
