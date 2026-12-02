import type { Quad } from "./types.js";

export class NQuadsParseError extends Error {
  readonly line: number;

  constructor(line: number, message: string) {
    super(`N-Quads line ${line}: ${message}`);
    this.name = "NQuadsParseError";
    this.line = line;
  }
}

/**
 * Strict derivative of the publisher's `parseSimpleNQuads`
 * (OriginTrail/dkg v10.1.3, packages/publisher/src/publish-handler.ts:1021-1095).
 *
 * The term strings are preserved exactly as written (including literal escapes,
 * language tags, and datatypes) because those bytes participate in the leaf
 * hash. IRIs are unwrapped from `<...>`; graph terms are retained for
 * skolemization but are excluded from the leaf hash.
 */
export function parseNQuads(text: string): Quad[] {
  if (typeof text !== "string") {
    throw new NQuadsParseError(0, "payload must be text");
  }

  const normalized = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const quads: Quad[] = [];
  const lines = normalized.split(/\r?\n/);

  for (let index = 0; index < lines.length; index++) {
    const line = (lines[index] as string).trim();
    if (line.length === 0 || line.startsWith("#")) continue;

    if (!line.endsWith(".")) {
      throw new NQuadsParseError(index + 1, "expected a trailing '.'");
    }

    const body = line.slice(0, -1).trim();
    if (body.length === 0) {
      throw new NQuadsParseError(index + 1, "empty statement");
    }

    const parts = splitNQuadLine(body, index + 1);
    if (parts.length < 3 || parts.length > 4) {
      throw new NQuadsParseError(index + 1, `expected 3 or 4 terms, found ${parts.length}`);
    }

    const rawSubject = parts[0] as string;
    const rawPredicate = parts[1] as string;
    const rawObject = parts[2] as string;
    const rawGraph = parts[3] ?? "";

    if (!isResource(rawSubject, true)) {
      throw new NQuadsParseError(index + 1, "subject must be an IRI or blank node");
    }
    if (!isIri(rawPredicate)) {
      throw new NQuadsParseError(index + 1, "predicate must be an IRI");
    }
    if (!isIri(rawObject) && !isBlankNode(rawObject) && !rawObject.startsWith('"')) {
      throw new NQuadsParseError(index + 1, "object must be an IRI, blank node, or literal");
    }
    if (rawGraph.length > 0 && !isResource(rawGraph, false)) {
      throw new NQuadsParseError(index + 1, "graph must be an IRI or blank node");
    }

    quads.push({
      subject: stripAngleBrackets(rawSubject),
      predicate: stripAngleBrackets(rawPredicate),
      object: rawObject.startsWith('"') ? rawObject : stripAngleBrackets(rawObject),
      graph: rawGraph.length > 0 ? stripAngleBrackets(rawGraph) : "",
    });
  }

  return quads;
}

export function countBlankNodes(quads: readonly Quad[]): number {
  const blankNodes = new Set<string>();
  for (const quad of quads) {
    if (isBlankNode(quad.subject)) blankNodes.add(quad.subject);
    if (isBlankNode(quad.object)) blankNodes.add(quad.object);
    if (isBlankNode(quad.graph)) blankNodes.add(quad.graph);
  }
  return blankNodes.size;
}

function isIri(value: string): boolean {
  return value.startsWith("<") && value.endsWith(">") && value.length > 2;
}

function isBlankNode(value: string): boolean {
  return value.startsWith("_:") && value.length > 2;
}

function isResource(value: string, allowBlankNode: boolean): boolean {
  return isIri(value) || (allowBlankNode && isBlankNode(value));
}

function stripAngleBrackets(value: string): string {
  return value.startsWith("<") && value.endsWith(">") ? value.slice(1, -1) : value;
}

function isWs(ch: string | undefined): boolean {
  return ch === " " || ch === "\t";
}

function splitNQuadLine(line: string, lineNumber: number): string[] {
  const parts: string[] = [];
  let i = 0;

  while (i < line.length) {
    while (i < line.length && isWs(line[i])) i++;
    if (i >= line.length) break;

    if (line[i] === "<") {
      const end = line.indexOf(">", i + 1);
      if (end === -1) {
        throw new NQuadsParseError(lineNumber, "unterminated IRI");
      }
      parts.push(line.slice(i, end + 1));
      i = end + 1;
      if (i < line.length && !isWs(line[i])) {
        throw new NQuadsParseError(lineNumber, "expected whitespace after IRI");
      }
    } else if (line[i] === '"') {
      let j = i + 1;
      let closed = false;
      while (j < line.length) {
        if (line[j] === "\\") {
          if (j + 1 >= line.length) {
            throw new NQuadsParseError(lineNumber, "dangling escape in string literal");
          }
          j += 2;
          continue;
        }
        if (line[j] === '"') {
          closed = true;
          j++;
          if (line[j] === "@") {
            const langStart = j + 1;
            j++;
            while (j < line.length && !isWs(line[j])) j++;
            if (j === langStart) {
              throw new NQuadsParseError(lineNumber, "empty language tag");
            }
          } else if (line[j] === "^" && line[j + 1] === "^") {
            j += 2;
            if (line[j] === "<") {
              const end = line.indexOf(">", j + 1);
              if (end === -1) {
                throw new NQuadsParseError(lineNumber, "unterminated datatype IRI");
              }
              if (end === j + 1) {
                throw new NQuadsParseError(lineNumber, "empty datatype IRI");
              }
              j = end + 1;
            } else {
              throw new NQuadsParseError(lineNumber, "literal datatype must be an IRI");
            }
          }
          break;
        }
        j++;
      }
      if (!closed) {
        throw new NQuadsParseError(lineNumber, "unterminated string literal");
      }
      if (j < line.length && !isWs(line[j])) {
        throw new NQuadsParseError(lineNumber, "expected whitespace after literal");
      }
      parts.push(line.slice(i, j));
      i = j;
    } else if (line[i] === "_") {
      let j = i;
      while (j < line.length && !isWs(line[j])) j++;
      const token = line.slice(i, j);
      if (!isBlankNode(token)) {
        throw new NQuadsParseError(lineNumber, "invalid blank node");
      }
      parts.push(token);
      i = j;
    } else {
      throw new NQuadsParseError(lineNumber, `unexpected token starting with '${line[i]}'`);
    }
  }

  return parts;
}
