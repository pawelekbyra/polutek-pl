// patron zone: the seller of the Premium checkout (lib/legal/seller.ts). The company data live in one
// place and match the Terms/Privacy Policy; the placeholder zeros never count as a NIP (LIVE sales stay closed).
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  getSellerRegistry,
  isSellerComplete,
  missingSellerFields,
  parseNip,
  SELLER_ADDRESS,
  SELLER_NAME,
  TERMS_SELLER_NAME,
  SELLER_NIP,
  sellerIdentityLine,
} from "@/lib/modules/patron-zone";
import { PATRON_SELLER, SELLER_NAME as CHECKOUT_SELLER_NAME, sellerName } from "@/app/components/premium-pass/pass-copy";
import { PURCHASE_CONFIRMATION_SELLER } from "@/lib/modules/payments/application/send-purchase-confirmation.use-case";
import { PolitykaContent, RegulaminContent } from "@/app/components/legal/LegalDocs";
import { EMAIL_IDENTITY_LINE } from "@/lib/modules/email/infrastructure/resend-email.transport";
import { txFor } from "../../i18n/mock-language";

// A checksum-valid example NIP, not a real entity.
const complete = { NEXT_PUBLIC_SELLER_NIP: "123-456-32-18" };
const plain = (value: string) => value.replace(/ /g, " ");

describe("seller name and office", () => {
  it("is POLUTEK sp. z o.o. with non-breaking spaces, shared by the checkout and the confirmation email", () => {
    expect(SELLER_NAME).toBe("POLUTEK\u00a0sp.\u00a0z\u00a0o.o.");
    for (const old of ["PERFECT", "P.S.A."]) expect(SELLER_NAME).not.toContain(old);
    expect(SELLER_ADDRESS).toBe("ul. Złota 7/28, 00-019 Warszawa");
    expect(CHECKOUT_SELLER_NAME).toBe(SELLER_NAME);
    expect(PURCHASE_CONFIRMATION_SELLER).toBe(SELLER_NAME);
    expect(PATRON_SELLER).toMatchObject({ name: SELLER_NAME, address: SELLER_ADDRESS });
  });

  it("keeps the previous name in the Terms; the office is the same in the Terms, the Privacy Policy and the email footer name", () => {
    for (const Doc of [RegulaminContent, PolitykaContent]) {
      const text = renderToStaticMarkup(React.createElement(Doc)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      expect(text).toContain(plain(TERMS_SELLER_NAME));
      expect(text).toContain(SELLER_ADDRESS);
    }
    expect(EMAIL_IDENTITY_LINE).toContain(plain(SELLER_NAME));
    expect(EMAIL_IDENTITY_LINE).toContain(SELLER_ADDRESS);
  });

  it("publishes the NIP (zeros until the real one is known), no REGON and no company register data", () => {
    for (const Doc of [RegulaminContent, PolitykaContent]) {
      const text = renderToStaticMarkup(React.createElement(Doc)).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
      expect(text).toContain("NIP 0000000000");
      for (const gone of ["KRS", "Kapitał akcyjny", "REGON", "POLUTEK MEDIA", "P.S.A."]) expect(text).not.toContain(gone);
    }
    expect(EMAIL_IDENTITY_LINE).toContain("NIP 0000000000");
    expect(EMAIL_IDENTITY_LINE).not.toMatch(/KRS|REGON/);
  });
});

describe("seller registry numbers", () => {
  it("accepts only a NIP with a valid checksum, normalised to digits", () => {
    expect(parseNip("123-456-32-18")).toBe("1234563218");
    expect(parseNip(" 1234563218 ")).toBe("1234563218");
    for (const bad of [undefined, null, "", "0000000000", "000-000-00-00", "1234567890", "123456321", "12345632189", "abcdefghij", "0000000000x"]) expect(parseNip(bad)).toBeNull();
  });

  it("zeros and empty values are never a complete seller", () => {
    expect(SELLER_NIP).toBe("0000000000");
    for (const value of ["", "0000000000"]) {
      expect(missingSellerFields(getSellerRegistry({ ...complete, NEXT_PUBLIC_SELLER_NIP: value }))).toEqual(["nip"]);
    }
  });

  it("reports what is missing; an invalid value counts as missing; the address is never missing", () => {
    expect(missingSellerFields(getSellerRegistry({}))).toEqual(["nip"]);
    expect(missingSellerFields(getSellerRegistry({ ...complete, NEXT_PUBLIC_SELLER_NIP: "1234567890" }))).toEqual(["nip"]);
    expect(isSellerComplete(getSellerRegistry(complete))).toBe(true);
    expect(getSellerRegistry({}).address).toBe(SELLER_ADDRESS);
  });

  it("the test environment has no NIP, so the checkout shows only the office", () => {
    expect(getSellerRegistry()).toEqual({ nip: null, address: SELLER_ADDRESS });
    expect(PATRON_SELLER).toMatchObject({ nip: null, address: SELLER_ADDRESS });
  });

  it("the identity line names the seller, the office and the register data (configured numbers replace the zeros)", () => {
    expect(sellerIdentityLine(getSellerRegistry({}))).toBe(`${SELLER_NAME}, ${SELLER_ADDRESS}, NIP 0000000000`);
    expect(sellerIdentityLine(getSellerRegistry(complete))).toContain("NIP 1234563218");
  });
});

describe("seller on the receipt and in the terms", () => {
  it("keeps the demo suffix while the NIP is missing and drops it once it is set", () => {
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
