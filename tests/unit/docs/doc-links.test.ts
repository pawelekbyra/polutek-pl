import { describe, expect, it } from "vitest";
import { checkDocs } from "../../../scripts/check-doc-links.mjs";

type DocLinkError = { file: string; line: number; kind: string; target: string; reason: string };

// Living docs must not point at files that do not exist (docs/README.md, "Kontrola linków").
describe("documentation links and repo paths", () => {
  it("every internal link and repo path in the living docs exists", () => {
    const { files, errors } = checkDocs() as { files: string[]; errors: DocLinkError[] };
    expect(files.length).toBeGreaterThan(50);
    expect(files).toContain("CLAUDE.md");
    expect(files).toContain("docs/README.md");
    expect(errors.map((e) => `${e.file}:${e.line} ${e.target} (${e.reason})`)).toEqual([]);
  });
});
