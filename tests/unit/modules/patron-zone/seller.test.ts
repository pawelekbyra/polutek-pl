// patron zone: the seller of the Premium checkout (lib/legal/seller.ts). The company data live in one
// place and match the Terms/Privacy Policy; the placeholder zeros never count as a NIP or KRS (LIVE sales stay closed).
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import {
  getSellerRegistry,
  isSellerComplete,
  missingSellerFields,
  parseKrs,
  parseNip,
  SELLER_ADDRESS,
  SELLER_KRS,
  SELLER_NAME,
  SELLER_NIP,
  sellerIdentityLine,
} from "@/lib/modules/patron-zone";
import { PATRON_SELLER, SELLER_NAME as CHECKOUT_SELLER_NAME, sellerName } from "@/app/components/premium-pass/pass-copy";
import { PURCHASE_CONFIRMATION_SELLER } from "@/lib/modules/payments/application/send-purchase-confirmation.use-case";
import { PolitykaContent, RegulaminContent } from "@/app/components/legal/LegalDocs";
import { EMAIL_IDENTITY_LINE } from "@/lib/modules/email/infrastructure/resend-email.transport";
import { txFor } from "../../i18n/mock-language";

// A checksum-valid example NIP and an example KRS, not a real entity.
const complete = { NEXT_PUBLIC_SELLER_NIP: "123-456-32-18", NEXT_PUBLIC_SELLER_KRS: "0000123456" };
const plain = (value: string) => value.replace(/ /g, " ");

describe("seller name and office", () => {
  it("is POLUTEK sp. z o.o. with non-breaking spaces, shared by the checkout and the confirmation email", () => {
    expect(SELLER_NAME).toBe("POLUTEK\u00a0sp.\u00a0z\u00a0o.o.");
    expect(SELLER_ADDRESS).toBe("ul. Złota 7/28, 00-019 Warszawa");
    expect(CHECKOUT_SELLER_NAME).toBe(SELLER_NAME);
    expect(PURCHASE_CONFIRMATION_SELLER).toBe(SELLER_NAME);
    expect(PATRON_SELLER).toMatchObject({ name: SELLER_NAME, address: SELLER_ADDRESS });
  });

  it("is the same entity and office the Terms, the Privacy Policy and the email footer name", () => {
    for (const Doc of [RegulaminContent, PolitykaContent]) {
      const text = renderToStaticMarkup(React.createElement(Doc)).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
      expect(text).toContain(plain(SELLER_NAME));
      expect(text).toContain(SELLER_ADDRESS);
    }
    expect(EMAIL_IDENTITY_LINE).toContain(plain(SELLER_NAME));
    expect(EMAIL_IDENTITY_LINE).toContain(SELLER_ADDRESS);
  });

  it("publishes the art. 206 KSH data, zeros until the real ones are known", () => {
    const court = "Sąd Rejonowy dla m.st. Warszawy w Warszawie, XII Wydział Gospodarczy Krajowego Rejestru Sądowego";
    for (const Doc of [RegulaminContent, PolitykaContent]) {
      const text = renderToStaticMarkup(React.createElement(Doc)).replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
      for (const part of ["z siedzibą w Warszawie", court, "KRS 0000000000", "NIP 0000000000", "REGON 000000000", "5 000,00 zł"]) expect(text).toContain(part);
    }
    for (const part of [court, "KRS 0000000000", "NIP 0000000000", "REGON 000000000", "kapitał zakładowy 5 000,00 zł"]) expect(EMAIL_IDENTITY_LINE).toContain(part);
  });
});

describe("seller registry numbers", () => {
  it("accepts only a NIP with a valid checksum, normalised to digits", () => {
    expect(parseNip("123-456-32-18")).toBe("1234563218");
    expect(parseNip(" 1234563218 ")).toBe("1234563218");
    for (const bad of [undefined, null, "", "0000000000", "000-000-00-00", "1234567890", "123456321", "12345632189", "abcdefghij", "0000000000x"]) expect(parseNip(bad)).toBeNull();
  });

  it("accepts a KRS of exactly 10 digits (not all zeros)", () => {
    expect(parseKrs("0000123456")).toBe("0000123456");
    for (const bad of [undefined, "", "123456", "00001234567", "0000000000", "KRS0000123"]) expect(parseKrs(bad)).toBeNull();
  });

  it("zeros and empty values are never a complete seller", () => {
    expect([SELLER_NIP, SELLER_KRS]).toEqual(["0000000000", "0000000000"]);
    for (const value of ["", "0000000000"]) {
      expect(missingSellerFields(getSellerRegistry({ ...complete, NEXT_PUBLIC_SELLER_NIP: value }))).toEqual(["nip"]);
      expect(missingSellerFields(getSellerRegistry({ ...complete, NEXT_PUBLIC_SELLER_KRS: value }))).toEqual(["krs"]);
    }
  });

  it("reports what is missing; an invalid value counts as missing; the address is never missing", () => {
    expect(missingSellerFields(getSellerRegistry({}))).toEqual(["nip", "krs"]);
    expect(missingSellerFields(getSellerRegistry({ ...complete, NEXT_PUBLIC_SELLER_NIP: "1234567890" }))).toEqual(["nip"]);
    expect(isSellerComplete(getSellerRegistry(complete))).toBe(true);
    expect(getSellerRegistry({}).address).toBe(SELLER_ADDRESS);
  });

  it("the test environment has no NIP/KRS, so the checkout shows only the office", () => {
    expect(getSellerRegistry()).toEqual({ nip: null, krs: null, address: SELLER_ADDRESS });
    expect(PATRON_SELLER).toMatchObject({ nip: null, krs: null, address: SELLER_ADDRESS });
  });

  it("the identity line names the seller, the office and the register data (configured numbers replace the zeros)", () => {
    expect(sellerIdentityLine("pl", getSellerRegistry({}))).toContain(`${SELLER_NAME}, ${SELLER_ADDRESS}, Sąd Rejonowy`);
    expect(sellerIdentityLine("pl", getSellerRegistry({}))).toContain("KRS 0000000000, NIP 0000000000, REGON 000000000, kapitał zakładowy 5 000,00 zł");
    expect(sellerIdentityLine("en", getSellerRegistry(complete))).toContain("KRS 0000123456, NIP 1234563218, REGON 000000000, share capital PLN 5,000.00");
  });
});

describe("seller on the receipt and in the terms", () => {
  it("keeps the demo suffix while NIP or KRS is missing and drops it once both are set", () => {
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
