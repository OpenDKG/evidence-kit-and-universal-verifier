import {
  readPack,
  verdictLabel,
  verdictTone,
  verify,
} from "@opendkg/evidence-core";
import type { VerdictV1 } from "@opendkg/evidence-core";

const TAG = "verify-proof";
const MAX_FETCH_BYTES = 26 * 1024 * 1024;

const STYLES = `
  :host {
    display: block;
    font-family: var(--verify-font, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif);
    color: var(--verify-fg, #16202a);
    contain: content;
  }
  .card {
    box-sizing: border-box;
    width: 100%;
    border: 1px solid var(--verify-border, #dbe3ea);
    border-radius: var(--verify-radius, 14px);
    background: var(--verify-bg, #ffffff);
    padding: 14px 16px;
    line-height: 1.45;
  }
  .head { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
  .badge {
    display: inline-flex; align-items: center; gap: 7px;
    padding: 5px 10px; border-radius: 999px;
    font-size: 12px; font-weight: 700; letter-spacing: .01em;
    background: var(--tone-bg, #f1f5f9); color: var(--tone-fg, #334155);
  }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--tone-fg, #334155); }
  .summary { margin: 10px 0 0; font-size: 14px; }
  .muted { color: var(--verify-muted, #5b6b7a); }
  .mono { font-family: var(--verify-mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; overflow-wrap: anywhere; }
  details { margin-top: 12px; border-top: 1px solid var(--verify-border, #dbe3ea); padding-top: 10px; }
  summary { cursor: pointer; font-size: 13px; font-weight: 650; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 4px 12px; margin: 10px 0 0; font-size: 12px; }
  dt { color: var(--verify-muted, #5b6b7a); }
  dd { margin: 0; overflow-wrap: anywhere; }
  ul { margin: 8px 0 0; padding-left: 18px; font-size: 12px; }
  .error { --tone-bg: #fdecec; --tone-fg: #a31818; }
  .green { --tone-bg: #e7f7ed; --tone-fg: #0a6b38; }
  .blue { --tone-bg: #e9f2ff; --tone-fg: #1557a6; }
  .red { --tone-bg: #fdecec; --tone-fg: #a31818; }
  .amber { --tone-bg: #fff4df; --tone-fg: #8a5a00; }
  .grey { --tone-bg: #eef2f6; --tone-fg: #445466; }
  @media (prefers-color-scheme: dark) {
    :host { color: var(--verify-fg, #e7edf3); }
    .card { background: var(--verify-bg, #131b24); border-color: var(--verify-border, #2b3948); }
    .muted, dt { color: var(--verify-muted, #9aabba); }
    details { border-color: var(--verify-border, #2b3948); }
    .green { --tone-bg: #0f2e20; --tone-fg: #7ee2a8; }
    .blue { --tone-bg: #102741; --tone-fg: #8ec5ff; }
    .red { --tone-bg: #3a1717; --tone-fg: #ff9c9c; }
    .amber { --tone-bg: #33270f; --tone-fg: #f2c46d; }
    .grey { --tone-bg: #202b36; --tone-fg: #b7c4d0; }
  }
`;

export class VerifyProofElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ["pack-url", "ual", "payload-url", "rpc", "state-index", "private-roots-url"];
  }

  private readonly root: ShadowRoot;
  private running = 0;

  constructor() {
    super();
    this.root = this.attachShadow({ mode: "open" });
  }

  connectedCallback(): void {
    this.renderLoading();
    void this.verify();
  }

  attributeChangedCallback(): void {
    if (this.isConnected) {
      this.renderLoading();
      void this.verify();
    }
  }

  async verify(): Promise<VerdictV1 | null> {
    const run = ++this.running;
    try {
      const verdict = await this.computeVerdict();
      if (run !== this.running) return null;
      this.renderVerdict(verdict);
      this.dispatchEvent(new CustomEvent("verify-result", { detail: verdict, bubbles: true, composed: true }));
      return verdict;
    } catch (error) {
      if (run !== this.running) return null;
      this.renderError(error instanceof Error ? error.message : String(error));
      this.dispatchEvent(new CustomEvent("verify-error", { detail: error, bubbles: true, composed: true }));
      return null;
    }
  }

  private async computeVerdict(): Promise<VerdictV1> {
    const packUrl = this.getAttribute("pack-url");
    const ual = this.getAttribute("ual");
    const payloadUrl = this.getAttribute("payload-url");
    const rpc = this.getAttribute("rpc") ?? undefined;
    const stateIndex = this.parseStateIndex();
    const privateRootsUrl = this.getAttribute("private-roots-url");

    if (packUrl) {
      const bytes = await fetchBytes(packUrl);
      const pack = readPack(bytes);
      if (ual && pack.manifest.ual !== ual) {
        throw new Error(`pack manifest UAL ${pack.manifest.ual} does not match ual attribute ${ual}`);
      }
      if (stateIndex !== undefined && stateIndex !== pack.manifest.state_index) {
        throw new Error(
          `state-index ${stateIndex} conflicts with manifest.state_index ${pack.manifest.state_index}`,
        );
      }
      return verify({
        ual: pack.manifest.ual,
        publicNq: pack.publicNq,
        privateRoots: pack.privateRoots,
        manifest: pack.manifest,
        payloadHashOk: pack.payloadHashOk,
        payloadSource: "pack",
        payloadPath: "public.nq",
        hasPrivate: pack.manifest.has_private,
        ...(pack.manifest.ka_id ? { kaId: pack.manifest.ka_id } : {}),
        ...(rpc ? { rpcUrl: rpc } : {}),
        ...(stateIndex !== undefined ? { stateIndex } : {}),
      });
    }

    if (!ual) {
      throw new Error("verify-proof requires pack-url, or ual with payload-url and rpc");
    }
    if (!payloadUrl) {
      throw new Error("A bare ual is not content verification; supply payload-url or pack-url");
    }
    if (!rpc) {
      throw new Error("ual + payload-url requires rpc for an on-chain check");
    }

    const publicNq = await fetchText(payloadUrl);
    const privateRoots = privateRootsUrl ? await fetchRoots(privateRootsUrl) : undefined;
    return verify({
      ual,
      publicNq,
      ...(privateRoots ? { privateRoots } : {}),
      rpcUrl: rpc,
      ...(stateIndex !== undefined ? { stateIndex } : {}),
    });
  }

  private parseStateIndex(): number | undefined {
    const raw = this.getAttribute("state-index");
    if (raw === null || raw === "") return undefined;
    if (!/^(0|[1-9][0-9]*)$/.test(raw)) throw new Error("state-index must be a non-negative integer");
    const value = Number(raw);
    if (!Number.isSafeInteger(value)) throw new Error("state-index is too large");
    return value;
  }

  private renderLoading(): void {
    this.root.innerHTML = `<style>${STYLES}</style>`;
    const card = this.element("div", "card grey");
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");
    const head = this.element("div", "head");
    const badge = this.element("span", "badge");
    badge.append(this.element("span", "dot"), document.createTextNode("Verifying"));
    head.append(badge);
    card.append(head, this.element("p", "summary muted", "Checking the evidence pack or on-chain root…"));
    this.root.append(card);
  }

  private renderError(message: string): void {
    this.root.innerHTML = `<style>${STYLES}</style>`;
    const card = this.element("div", "card error");
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");
    const head = this.element("div", "head");
    const badge = this.element("span", "badge");
    badge.append(this.element("span", "dot"), document.createTextNode("Verification error"));
    head.append(badge);
    card.append(head, this.element("p", "summary", message));
    this.root.append(card);
  }

  private renderVerdict(verdict: VerdictV1): void {
    this.root.innerHTML = `<style>${STYLES}</style>`;
    const tone = verdictTone(verdict.status);
    const card = this.element("div", `card ${tone}`);
    card.setAttribute("role", "status");
    card.setAttribute("aria-live", "polite");
    const head = this.element("div", "head");
    const badge = this.element("span", "badge");
    badge.append(this.element("span", "dot"), document.createTextNode(verdictLabel(verdict.status)));
    head.append(badge);
    card.append(head);

    const summary = this.element("p", "summary");
    if (verdict.status === "verified_on_chain") {
      summary.textContent = "The payload matches the on-chain Merkle commitment.";
    } else if (verdict.status === "pack_consistent_offline") {
      summary.textContent = "The payload matches the unsigned offline manifest. This is not an on-chain check.";
    } else if (verdict.status === "local_root_match_offline") {
      summary.textContent = "The payload matches the caller-supplied root. This is not an on-chain check.";
    } else if (verdict.status === "private_content_unavailable") {
      summary.textContent = "The public payload did not match; private content was not supplied.";
    } else {
      summary.textContent = verdictLabel(verdict.status);
    }
    card.append(summary);

    const details = this.element("details");
    details.append(this.element("summary", "", "Technical details"));
    const dl = this.element("dl");
    this.addRow(dl, "Mode", verdict.verification_mode);
    this.addRow(dl, "UAL", verdict.ual, true);
    this.addRow(dl, "KA id", verdict.ka_id ?? "n/a", true);
    this.addRow(dl, "State index", verdict.state_index === null ? "n/a" : `${verdict.state_index}${verdict.is_latest ? " (latest)" : ""}`);
    this.addRow(dl, "Computed root", verdict.computed_root ?? "n/a", true);
    this.addRow(dl, "Expected root", verdict.expected_root ?? "n/a", true);
    this.addRow(dl, "Leaf count", `${verdict.computed_leaf_count ?? "n/a"}${verdict.expected_leaf_count === null ? "" : ` / ${verdict.expected_leaf_count}`}`);
    this.addRow(dl, "Publisher", verdict.publisher ?? "n/a", true);
    this.addRow(dl, "Author", verdict.author ?? "Not attested", true);
    this.addRow(dl, "Timestamp", verdict.timestamp ?? "n/a");
    this.addRow(dl, "Contract", verdict.contract_version ?? "n/a");
    this.addRow(dl, "RPC", verdict.rpc_url ?? "none", true);
    this.addRow(
      dl,
      "Payload",
      `${verdict.payload.source} (${verdict.payload.path}) · ${verdict.payload.triple_count} triples, ${verdict.payload.blank_nodes_skolemized} blank nodes`,
    );
    details.append(dl);

    if (verdict.warnings.length > 0) {
      const list = this.element("ul");
      for (const warning of verdict.warnings) list.append(this.element("li", "", warning));
      details.append(list);
    }
    card.append(details);
    this.root.append(card);
  }

  private addRow(dl: HTMLElement, label: string, value: string, mono = false): void {
    dl.append(this.element("dt", "", label), this.element("dd", mono ? "mono" : "", value));
  }

  private element<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className = "",
    text?: string,
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
}

function resolveHttpUrl(url: string): string {
  const parsed = new URL(url, document.baseURI);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}"; only http: and https: are allowed`);
  }
  return parsed.toString();
}

async function readBoundedBytes(response: Response, url: string): Promise<Uint8Array> {
  const headerLength = response.headers.get("content-length");
  if (headerLength !== null) {
    const parsedLength = Number(headerLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_FETCH_BYTES) {
      throw new Error(`Response from ${url} exceeds the ${MAX_FETCH_BYTES} byte safety limit`);
    }
  }

  if (response.body && typeof response.body.getReader === "function") {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          total += value.byteLength;
          if (total > MAX_FETCH_BYTES) {
            await reader.cancel();
            throw new Error(`Response from ${url} exceeds the ${MAX_FETCH_BYTES} byte safety limit`);
          }
          chunks.push(value);
        }
      }
    } finally {
      reader.releaseLock();
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }

  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_FETCH_BYTES) {
    throw new Error(`Response from ${url} exceeds the ${MAX_FETCH_BYTES} byte safety limit`);
  }
  return bytes;
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(resolveHttpUrl(url));
  if (!response.ok) throw new Error(`Could not fetch ${url}: HTTP ${response.status}`);
  return readBoundedBytes(response, url);
}

async function fetchText(url: string): Promise<string> {
  const bytes = await fetchBytes(url);
  return new TextDecoder("utf-8").decode(bytes);
}

async function fetchRoots(url: string): Promise<string[]> {
  const value = JSON.parse(await fetchText(url)) as unknown;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new Error(`${url} must be a JSON array of 0x-prefixed 32-byte hex strings`);
  }
  return value as string[];
}

if (!customElements.get(TAG)) {
  customElements.define(TAG, VerifyProofElement);
}

declare global {
  interface HTMLElementTagNameMap {
    "verify-proof": VerifyProofElement;
  }
}
