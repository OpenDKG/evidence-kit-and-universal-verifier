import { describe, expect, it } from "vitest";
import { NQuadsParseError, countBlankNodes, parseNQuads } from "../src/parse.js";

describe("parseNQuads", () => {
  it("preserves literal lexical forms and unwraps IRIs", () => {
    const quads = parseNQuads(
      '<http://example.org/s> <http://example.org/p> "hello"@en-US .\r\n' +
        '<http://example.org/s> <http://example.org/p> "42"^^<http://www.w3.org/2001/XMLSchema#integer> <http://example.org/g> .\n',
    );
    expect(quads).toHaveLength(2);
    expect(quads[0]).toEqual({
      subject: "http://example.org/s",
      predicate: "http://example.org/p",
      object: '"hello"@en-US',
      graph: "",
    });
    expect(quads[1]?.object).toBe(
      '"42"^^<http://www.w3.org/2001/XMLSchema#integer>',
    );
    expect(quads[1]?.graph).toBe("http://example.org/g");
  });

  it("handles escaped quotes and backslashes", () => {
    const quads = parseNQuads(
      '<http://example.org/s> <http://example.org/p> "a \\"quoted\\" value \\\\ end" .\n',
    );
    expect(quads).toHaveLength(1);
    expect(quads[0]?.object).toBe('"a \\"quoted\\" value \\\\ end"');
  });

  it("skips comments and blank lines", () => {
    const quads = parseNQuads(
      "# comment\n\n<http://example.org/s> <http://example.org/p> \"x\" .\n",
    );
    expect(quads).toHaveLength(1);
  });

  it("counts unique blank nodes", () => {
    const quads = parseNQuads(
      '_:a <http://example.org/p> _:b .\n_:a <http://example.org/p> _:a .\n',
    );
    expect(countBlankNodes(quads)).toBe(2);
  });

  it("rejects a missing trailing dot", () => {
    expect(() => parseNQuads('<http://example.org/s> <http://example.org/p> "x"\n'))
      .toThrowError(NQuadsParseError);
  });

  it("rejects a blank-node predicate", () => {
    expect(() => parseNQuads('_:a _:p "x" .\n')).toThrowError(/predicate/);
  });

  it("rejects a fifth term", () => {
    expect(() => parseNQuads('<http://e/s> <http://e/p> "x" <http://e/g> <http://e/g2> .\n'))
      .toThrowError(/expected 3 or 4 terms/);
  });

  it("accepts tab-separated N-Quads terms", () => {
    const quads = parseNQuads('<http://e/s>\t<http://e/p>\t"tabbed"@en\t.\n');
    expect(quads).toHaveLength(1);
    expect(quads[0]?.object).toBe('"tabbed"@en');
  });

  it("fails closed on unterminated literals, trailing garbage, and empty terms", () => {
    expect(() => parseNQuads('<http://e/s> <http://e/p> "unclosed .\n')).toThrowError(NQuadsParseError);
    expect(() => parseNQuads('<http://e/s> <http://e/p> <http://e/o> garbage .\n')).toThrowError(NQuadsParseError);
    expect(() => parseNQuads('<> <http://e/p> "x" .\n')).toThrowError(NQuadsParseError);
    expect(() => parseNQuads('_: <http://e/p> "x" .\n')).toThrowError(NQuadsParseError);
  });
});
