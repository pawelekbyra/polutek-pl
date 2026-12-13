// The seller (docs/architecture/patron-zone.md).
// The seller of the Premium checkout AND the owner of the service / data controller, the ONE place to edit its data (owner
// decision 2026-12-13: POLUTEK MEDIA P.S.A., a prosta spółka akcyjna). Used by the Terms and the Privacy Policy (app/components/legal), the checkout
// (app/components/premium-pass/pass-copy.ts), the purchase-confirmation email and the footer of every automatic email.
// The NBSPs keep the name on one line.
//
// THE COMPANY DATA BELOW ARE NOT REAL YET: KRS, NIP and REGON are zeros and the share capital is the statutory minimum of a P.S.A.
// (owner: zeros rather than visible placeholders). Replace them here with the data from the register. Zeros never count as
// a NIP or KRS (parseNip/parseKrs), so the seller stays "incomplete": the receipt and the Premium summary keep the
// "(demo data)" suffix and LIVE Premium sales stay closed (SELLER_INCOMPLETE in payments-mode.ts).
// Build-time variables NEXT_PUBLIC_SELLER_NIP / NEXT_PUBLIC_SELLER_KRS (build.env, inlined by next.config.mjs, so a change
// needs a new image) override SELLER_NIP / SELLER_KRS when set; an INVALID value counts as missing.
export const SELLER_NAME = "POLUTEK\u00a0MEDIA\u00a0P.S.A.";

/** The registered office ("siedziba") and the address of the seller. */
export const SELLER_SEAT = { pl: "z siedzibą w Warszawie", en: "registered office: Warsaw" } as const;
export const SELLER_ADDRESS = "ul. Złota 7/28, 00-019 Warszawa";

export const SELLER_REGISTRY_COURT = {
  pl: "Sąd Rejonowy dla m.st. Warszawy w Warszawie, XII Wydział Gospodarczy Krajowego Rejestru Sądowego",
  en: "District Court for the Capital City of Warsaw in Warsaw, 12th Commercial Division of the National Court Register",
} as const;
export const SELLER_KRS = "0000000000";
export const SELLER_NIP = "0000000000";
export const SELLER_REGON = "000000000";
export const SELLER_SHARE_CAPITAL = { pl: "1,00 zł", en: "PLN 1.00" } as const;

export type SellerField = "nip" | "krs";

export interface SellerRegistry {
  nip: string | null;
  krs: string | null;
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

/** A KRS number (exactly 10 digits, not all zeros), or null when empty or invalid. */
export function parseKrs(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/\s/g, "");
  return /^\d{10}$/.test(digits) && !/^0+$/.test(digits) ? digits : null;
}

/**
 * The VALID registry numbers in force (null while missing or a placeholder): this is what the LIVE sales guard reads.
 * Without an argument it reads literal `process.env.NEXT_PUBLIC_*` references on purpose (the build inlines them, so the
 * browser and the standalone server get them too); with an env object (tests, pure callers) it reads that object. An unset
 * variable falls back to the constant above. The address is always the constant SELLER_ADDRESS.
 */
export function getSellerRegistry(env?: Readonly<Record<string, string | undefined>>): SellerRegistry {
  const nip = env ? env.NEXT_PUBLIC_SELLER_NIP : process.env.NEXT_PUBLIC_SELLER_NIP;
  const krs = env ? env.NEXT_PUBLIC_SELLER_KRS : process.env.NEXT_PUBLIC_SELLER_KRS;
  return { nip: parseNip(nip || SELLER_NIP), krs: parseKrs(krs || SELLER_KRS), address: SELLER_ADDRESS };
}

/** Which registry numbers are still missing (or invalid). Empty = the seller can be named in full. */
export function missingSellerFields(registry: Pick<SellerRegistry, "nip" | "krs"> = getSellerRegistry()): SellerField[] {
  return (["nip", "krs"] as const).filter((field) => !registry[field]);
}

export function isSellerComplete(registry: Pick<SellerRegistry, "nip" | "krs"> = getSellerRegistry()): boolean {
  return missingSellerFields(registry).length === 0;
}

/**
 * The data a Polish company must publish (KSH; a P.S.A. has a "kapitał akcyjny", not a "kapitał zakładowy": a lawyer confirms before real sales) besides its name and address: registry court, KRS, NIP, REGON and
 * share capital. Used for the TEXT of documents and emails, so a missing number shows the placeholder zeros; never use it
 * to decide whether the seller is complete (that is getSellerRegistry/isSellerComplete).
 */
export function sellerCompanyData(language: "pl" | "en", registry: Pick<SellerRegistry, "nip" | "krs"> = getSellerRegistry()) {
  return {
    court: SELLER_REGISTRY_COURT[language],
    krs: registry.krs ?? SELLER_KRS,
    nip: registry.nip ?? SELLER_NIP,
    regon: SELLER_REGON,
    shareCapital: SELLER_SHARE_CAPITAL[language],
  };
}

/** The seller in one line for durable records (purchase confirmation, email footer): name, address, then the registry data. */
export function sellerIdentityLine(language: "pl" | "en" = "pl", registry: SellerRegistry = getSellerRegistry()): string {
  const data = sellerCompanyData(language, registry);
  return [
    SELLER_NAME,
    registry.address,
    data.court,
    `KRS ${data.krs}`,
    `NIP ${data.nip}`,
    `REGON ${data.regon}`,
    `${language === "pl" ? "kapitał akcyjny" : "share capital"} ${data.shareCapital}`,
  ].join(", ");
}
