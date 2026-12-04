// patron zone: the seller of the Premium checkout (lib/modules/patron-zone/domain/seller.ts). The company name lives in
// one place; its registry data (NIP, KRS, address) only ever comes from validated build-time variables, never from code.
import { describe, expect, it } from "vitest";
import {
  getSellerRegistry,
  isSellerComplete,
  missingSellerFields,
  parseKrs,
  parseNip,
  parseSellerAddress,
  SELLER_NAME,
  sellerIdentityLine,
} from "@/lib/modules/patron-zone";
import { PATRON_SELLER, SELLER_NAME as CHECKOUT_SELLER_NAME, sellerName } from "@/app/components/premium-pass/pass-copy";
import { PURCHASE_CONFIRMATION_SELLER } from "@/lib/modules/payments/application/send-purchase-confirmation.use-case";
import { txFor } from "../../i18n/mock-language";

// A checksum-valid example NIP and example KRS/address, not a real company.
const complete = { NEXT_PUBLIC_SELLER_NIP: "123-456-32-18", NEXT_PUBLIC_SELLER_KRS: "0000123456", NEXT_PUBLIC_SELLER_ADDRESS: "ul. Przykładowa 1,  00-001 Warszawa" };

describe("seller name", () => {
  it("is POLUTEK sp. z o.o. with non-breaking spaces, shared by the checkout and the confirmation email", () => {
    expect(SELLER_NAME).toBe("POLUTEK sp. z o.o.");
    expect(CHECKOUT_SELLER_NAME).toBe(SELLER_NAME);
    expect(PURCHASE_CONFIRMATION_SELLER).toBe(SELLER_NAME);
    expect(PATRON_SELLER.name).toBe(SELLER_NAME);
  });
});

describe("seller registry data", () => {
  it("accepts only a NIP with a valid checksum, normalised to digits", () => {
    expect(parseNip("123-456-32-18")).toBe("1234563218");
    expect(parseNip(" 1234563218 ")).toBe("1234563218");
    for (const bad of [undefined, null, "", "1234567890", "123456321", "12345632189", "abcdefghij", "0000000000x"]) expect(parseNip(bad)).toBeNull();
  });

  it("accepts a KRS of exactly 10 digits (not all zeros)", () => {
    expect(parseKrs("0000123456")).toBe("0000123456");
    for (const bad of [undefined, "", "123456", "00001234567", "0000000000", "KRS0000123"]) expect(parseKrs(bad)).toBeNull();
  });

  it("accepts a one-line address and collapses whitespace", () => {
    expect(parseSellerAddress("  ul. Przykładowa 1,\n 00-001 Warszawa ")).toBe("ul. Przykładowa 1, 00-001 Warszawa");
    for (const bad of [undefined, "", "   ", "ul.", "x".repeat(201)]) expect(parseSellerAddress(bad)).toBeNull();
  });

  it("reports what is missing; an invalid value counts as missing", () => {
    expect(missingSellerFields(getSellerRegistry({}))).toEqual(["nip", "krs", "address"]);
    expect(missingSellerFields(getSellerRegistry({ ...complete, NEXT_PUBLIC_SELLER_NIP: "1234567890" }))).toEqual(["nip"]);
    expect(isSellerComplete(getSellerRegistry(complete))).toBe(true);
  });

  it("the test environment has no registry data, so the checkout shows none", () => {
    expect(getSellerRegistry()).toEqual({ nip: null, krs: null, address: null });
    expect(PATRON_SELLER).toMatchObject({ nip: null, krs: null, address: null });
  });

  it("the identity line names the company and only the configured data", () => {
    expect(sellerIdentityLine(getSellerRegistry({}))).toBe(SELLER_NAME);
    expect(sellerIdentityLine(getSellerRegistry(complete))).toBe(`${SELLER_NAME}, ul. Przykładowa 1, 00-001 Warszawa, NIP 1234563218, KRS 0000123456`);
  });
});

describe("seller on the receipt and in the terms", () => {
  it("keeps the demo suffix while registry data is missing and drops it once complete", () => {
    expect(sellerName(txFor("pl"))).toBe(`${SELLER_NAME} (dane demo)`);
    expect(sellerName(txFor("en"))).toBe(`${SELLER_NAME} (demo data)`);
    const saved = { ...PATRON_SELLER };
    try {
      Object.assign(PATRON_SELLER, getSellerRegistry(complete));
      expect(sellerName(txFor("pl"))).toBe(SELLER_NAME);
    } finally {
      Object.assign(PATRON_SELLER, saved);
    }
  });
});
