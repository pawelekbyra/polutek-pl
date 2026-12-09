// The seller data moved to lib/legal/seller.ts (the one place to edit them): the legal documents and the email footer use
// them too, and the email module must not import patron-zone. Re-exported here for the patron zone.
export * from "@/lib/legal/seller";
