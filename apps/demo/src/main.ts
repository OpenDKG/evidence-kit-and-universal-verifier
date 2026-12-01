import {
  PackError,
  RpcClient,
  parseUal,
  readOnChainState,
  readPack,
  resolveOnChainKaId,
  verdictLabel,
  verdictTone,
  verify,
} from "@opendkg/evidence-core";
import type { PackContents, VerdictV1, VerdictStatus } from "@opendkg/evidence-core";
import "./style.css";

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
};

const tabPack = $<HTMLButtonElement>("tab-pack");
const tabUal = $<HTMLButtonElement>("tab-ual");
const panelPack = $<HTMLDivElement>("panel-pack");
const panelUal = $<HTMLDivElement>("panel-ual");
const dropzone = $<HTMLDivElement>("dropzone");
const packFile = $<HTMLInputElement>("pack-file");
const packSummary = $<HTMLDivElement>("pack-summary");
const packRpc = $<HTMLInputElement>("pack-rpc");
const verifyPackButton = $<HTMLButtonElement>("verify-pack");
const loadSampleButton = $<HTMLButtonElement>("load-sample");
const ualInput = $<HTMLInputElement>("ual");
const payloadFile = $<HTMLInputElement>("payload-file");
const privateRootsFile = $<HTMLInputElement>("private-roots-file");
const ualRpc = $<HTMLInputElement>("ual-rpc");
const ualStateIndex = $<HTMLInputElement>("ual-state-index");
const loadHistoryButton = $<HTMLButtonElement>("load-history");
const historyField = $<HTMLLabelElement>("history-field");
const historySelect = $<HTMLSelectElement>("ual-history");
const verifyUalButton = $<HTMLButtonElement>("verify-ual");
const message = $<HTMLDivElement>("message");
const result = $<HTMLElement>("result");

let currentPack: PackContents | null = null;

tabPack.addEventListener("click", () => selectTab("pack"));
tabUal.addEventListener("click", () => selectTab("ual"));

function selectTab(tab: "pack" | "ual"): void {
  const packSelected = tab === "pack";
  tabPack.classList.toggle("active", packSelected);
  tabUal.classList.toggle("active", !packSelected);
  tabPack.setAttribute("aria-selected", String(packSelected));
  tabUal.setAttribute("aria-selected", String(!packSelected));
  panelPack.classList.toggle("hidden", !packSelected);
  panelUal.classList.toggle("hidden", packSelected);
}

dropzone.addEventListener("click", () => packFile.click());
dropzone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    packFile.click();
  }
});

packFile.addEventListener("change", () => {
  const file = packFile.files?.[0];
  if (file) void loadPackFile(file);
});

for (const eventName of ["dragenter", "dragover"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.add("drag");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropzone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropzone.classList.remove("drag");
  });
}
dropzone.addEventListener("drop", (event) => {
  const file = event.dataTransfer?.files?.[0];
  if (file) void loadPackFile(file);
});

verifyPackButton.addEventListener("click", () => void runPackVerification());
loadSampleButton.addEventListener("click", () => void loadSample());
verifyUalButton.addEventListener("click", () => void runUalVerification());
loadHistoryButton.addEventListener("click", () => void loadHistory());
historySelect.addEventListener("change", () => {
  ualStateIndex.value = historySelect.value;
});
ualInput.addEventListener("input", resetHistory);
ualRpc.addEventListener("input", resetHistory);

async function loadPackFile(file: File): Promise<void> {
  hideMessage();
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    loadPackBytes(bytes, file.name);
  } catch (error) {
    currentPack = null;
    verifyPackButton.disabled = true;
    packSummary.classList.add("hidden");
    showMessage(error instanceof Error ? error.message : String(error), "error");
  }
}

function loadPackBytes(bytes: Uint8Array, label: string): void {
  try {
    currentPack = readPack(bytes);
    verifyPackButton.disabled = false;
    renderPackSummary(currentPack, label);
    showMessage("Pack loaded. Choose an RPC for a live check, or verify offline.", "ok");
  } catch (error) {
    currentPack = null;
    verifyPackButton.disabled = true;
    packSummary.classList.add("hidden");
    if (error instanceof PackError) {
      showMessage(`Pack error (${error.code}): ${error.message}`, "error");
    } else {
      showMessage(error instanceof Error ? error.message : String(error), "error");
    }
  }
}

function renderPackSummary(pack: PackContents, label: string): void {
  const rows: Array<[string, string, boolean?]> = [
    ["File", label],
    ["UAL", pack.manifest.ual, true],
    ["State index", String(pack.manifest.state_index)],
    ["Expected root", pack.manifest.expected_root, true],
    ["Expected leaf count", String(pack.manifest.expected_leaf_count)],
    ["Private content", pack.manifest.has_private ? "declared" : "none"],
    ["Payload SHA-256", pack.payloadSha256, true],
  ];
  const fragment = document.createDocumentFragment();
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = "Evidence pack ready";
  fragment.append(title);
  for (const [name, value, mono] of rows) {
    const row = document.createElement("div");
    const strong = document.createElement("span");
    strong.textContent = `${name}: `;
    const span = document.createElement("span");
    span.className = mono ? "mono" : "";
    span.textContent = value;
    row.append(strong, span);
    fragment.append(row);
  }
  packSummary.replaceChildren(fragment);
  packSummary.classList.remove("hidden");
}

async function runPackVerification(): Promise<void> {
  if (!currentPack) return;
  hideMessage();
  setBusy(verifyPackButton, true, "Verifying…");
  try {
    const rpc = packRpc.value.trim();
    const verdict = await verify({
      ual: currentPack.manifest.ual,
      publicNq: currentPack.publicNq,
      privateRoots: currentPack.privateRoots,
      manifest: currentPack.manifest,
      payloadHashOk: currentPack.payloadHashOk,
      payloadSource: "pack",
      payloadPath: "public.nq",
      hasPrivate: currentPack.manifest.has_private,
      ...(currentPack.manifest.ka_id ? { kaId: currentPack.manifest.ka_id } : {}),
      ...(rpc ? { rpcUrl: rpc } : {}),
    });
    renderVerdict(verdict);
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setBusy(verifyPackButton, false, "Verify pack");
  }
}

async function loadHistory(): Promise<void> {
  hideMessage();
  const ual = ualInput.value.trim();
  if (!ual) {
    showMessage("Enter a UAL.", "error");
    return;
  }
  const rpc = ualRpc.value.trim();
  if (!rpc) {
    showMessage("Enter an RPC endpoint.", "error");
    return;
  }

  loadHistoryButton.disabled = true;
  loadHistoryButton.textContent = "Loading…";
  try {
    const identity = parseUal(ual);
    const client = new RpcClient(rpc);
    const candidate = await resolveOnChainKaId(client, identity);
    const state = await readOnChainState(client, identity.chain, candidate.kaId);

    historySelect.replaceChildren();
    for (const root of state.roots) {
      const option = document.createElement("option");
      option.value = String(root.index);
      const leaf = root.leafCount === null ? "leaf count n/a" : `${root.leafCount} leaves`;
      option.textContent = `[${root.index}] ${root.root.slice(0, 10)}…${root.root.slice(-8)} · ${leaf} · ${root.timestamp ?? "no timestamp"}`;
      historySelect.append(option);
    }

    const latest = state.roots[state.roots.length - 1];
    if (latest) {
      historySelect.value = String(latest.index);
      ualStateIndex.value = String(latest.index);
    }
    historyField.classList.remove("hidden");
    showMessage(
      `Loaded ${state.roots.length} root(s) from ${state.contractVersion}.`,
      "ok",
    );
  } catch (error) {
    resetHistory();
    showMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    loadHistoryButton.disabled = false;
    loadHistoryButton.textContent = "Load root history";
  }
}

function resetHistory(): void {
  historyField.classList.add("hidden");
  historySelect.replaceChildren();
  ualStateIndex.value = "";
}

async function runUalVerification(): Promise<void> {
  hideMessage();
  const ual = ualInput.value.trim();
  if (!ual) {
    showMessage("Enter a UAL.", "error");
    return;
  }
  const rpc = ualRpc.value.trim();
  if (!rpc) {
    showMessage("UAL mode requires an RPC endpoint.", "error");
    return;
  }
  const file = payloadFile.files?.[0];
  if (!file) {
    showMessage("Choose a public N-Quads payload.", "error");
    return;
  }
  const stateIndexText = ualStateIndex.value.trim();
  if (stateIndexText && !/^(0|[1-9][0-9]*)$/.test(stateIndexText)) {
    showMessage("State index must be a non-negative integer, or empty for latest.", "error");
    return;
  }
  const stateIndex = stateIndexText ? Number(stateIndexText) : undefined;

  setBusy(verifyUalButton, true, "Verifying…");
  try {
    const publicNq = await file.text();
    const privateRoots = privateRootsFile.files?.[0]
      ? await readPrivateRoots(privateRootsFile.files[0])
      : undefined;

    const verdict = await verify({
      ual,
      publicNq,
      rpcUrl: rpc,
      payloadSource: "file",
      payloadPath: file.name,
      ...(privateRoots ? { privateRoots } : {}),
      ...(stateIndex !== undefined ? { stateIndex } : {}),
    });
    renderVerdict(verdict);
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setBusy(verifyUalButton, false, "Verify on-chain");
  }
}

async function readPrivateRoots(file: File): Promise<string[]> {
  const value = JSON.parse(await file.text()) as unknown;
  if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
    throw new Error("Private roots must be a JSON array of 0x-prefixed 32-byte hex strings.");
  }
  return value as string[];
}

async function loadSample(): Promise<void> {
  hideMessage();
  try {
    const response = await fetch(new URL("./fixtures/labstrail-ka-58.pack.zip", document.baseURI));
    if (!response.ok) throw new Error(`Could not fetch the sample pack: HTTP ${response.status}`);
    loadPackBytes(new Uint8Array(await response.arrayBuffer()), "labstrail-ka-58.pack.zip");
    selectTab("pack");
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error), "error");
  }
}

function renderVerdict(verdict: VerdictV1): void {
  const tone = verdictTone(verdict.status);
  const card = document.createElement("article");
  card.className = `verdict ${tone}`;

  const head = document.createElement("div");
  head.className = "verdict-head";
  const headText = document.createElement("div");
  const pill = document.createElement("span");
  pill.className = "status-pill";
  const dot = document.createElement("span");
  dot.className = "dot";
  pill.append(dot, document.createTextNode(verdictLabel(verdict.status)));
  const title = document.createElement("h2");
  title.textContent = headline(verdict.status);
  const lead = document.createElement("p");
  lead.textContent = explanation(verdict.status);
  headText.append(pill, title, lead);
  head.append(headText);
  card.append(head);

  const body = document.createElement("div");
  body.className = "verdict-body";

  const rootPair = document.createElement("div");
  rootPair.className = "root-pair";
  rootPair.append(
    rootCard("Computed root", verdict.computed_root),
    rootCard("Expected root", verdict.expected_root),
  );
  body.append(rootPair);

  const meta = document.createElement("dl");
  meta.className = "meta-grid";
  addMeta(meta, "UAL", verdict.ual, true);
  addMeta(meta, "Chain", verdict.chain);
  addMeta(meta, "KA id", verdict.ka_id ?? "n/a", true);
  addMeta(meta, "State index", verdict.state_index === null ? "n/a" : `${verdict.state_index}${verdict.is_latest ? " (latest)" : ""}`);
  addMeta(meta, "Leaf count", `${verdict.computed_leaf_count ?? "n/a"}${verdict.expected_leaf_count === null ? "" : ` / expected ${verdict.expected_leaf_count}`}`);
  addMeta(meta, "Publisher", verdict.publisher ?? "n/a", true);
  addMeta(meta, "Author", verdict.author ?? "Not attested", true);
  addMeta(meta, "Timestamp", verdict.timestamp ?? "n/a");
  addMeta(meta, "Contract", verdict.contract_version ?? "n/a");
  addMeta(meta, "RPC", verdict.rpc_url ?? "none", true);
  addMeta(meta, "Payload", `${verdict.payload.triple_count} triples · ${verdict.payload.blank_nodes_skolemized} blank nodes`);
  body.append(meta);

  const checks = document.createElement("div");
  checks.className = "checks";
  for (const [name, check] of Object.entries(verdict.checks)) {
    const chip = document.createElement("span");
    const state = check.ok === null ? "skip" : check.ok ? "ok" : "bad";
    chip.className = `check ${state}`;
    chip.textContent = `${name.replaceAll("_", " ")}: ${check.ok === null ? "skipped" : check.ok ? "ok" : "failed"}`;
    if (check.detail) chip.title = check.detail;
    checks.append(chip);
  }
  body.append(checks);

  if (verdict.warnings.length > 0) {
    const list = document.createElement("ul");
    list.className = "warnings";
    for (const warning of verdict.warnings) {
      const item = document.createElement("li");
      item.textContent = warning;
      list.append(item);
    }
    body.append(list);
  }

  const details = document.createElement("details");
  details.className = "json-details";
  const summary = document.createElement("summary");
  summary.textContent = "Machine-readable verdict (dkg-verify/v1)";
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(verdict, null, 2);
  details.append(summary, pre);
  body.append(details);

  card.append(body);
  result.replaceChildren(card);
  result.classList.remove("hidden");
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function rootCard(label: string, value: string | null): HTMLElement {
  const card = document.createElement("div");
  card.className = "root-card";
  const name = document.createElement("div");
  name.className = "label";
  name.textContent = label;
  const text = document.createElement("div");
  text.className = "value";
  text.textContent = value ?? "n/a";
  card.append(name, text);
  return card;
}

function addMeta(dl: HTMLElement, label: string, value: string, mono = false): void {
  const group = document.createElement("div");
  const dt = document.createElement("dt");
  dt.textContent = label;
  const dd = document.createElement("dd");
  if (mono) dd.className = "mono";
  dd.textContent = value;
  group.append(dt, dd);
  dl.append(group);
}

function headline(status: VerdictStatus): string {
  switch (status) {
    case "verified_on_chain":
      return "The payload matches the chain.";
    case "pack_consistent_offline":
      return "The pack is internally consistent.";
    case "local_root_match_offline":
      return "The payload matches the expected root.";
    case "content_mismatch":
      return "The content does not match.";
    case "private_content_unavailable":
      return "Private content is missing.";
    case "not_found_on_chain":
      return "No such root on chain.";
    case "unsupported_version":
      return "Unsupported contract or pack version.";
    case "invalid_ual":
      return "The UAL is not valid.";
    case "data_unavailable":
      return "The required data is unavailable.";
  }
}

function explanation(status: VerdictStatus): string {
  switch (status) {
    case "verified_on_chain":
      return "The computed Merkle root and comparable leaf count match the pinned DKGKnowledgeAssets contract at the selected state index.";
    case "pack_consistent_offline":
      return "The payload matches the unsigned manifest. No live RPC check was performed, so this is not proof of on-chain anchoring.";
    case "local_root_match_offline":
      return "The payload matches a root supplied by the caller. This is an offline consistency check.";
    case "content_mismatch":
      return "The computed commitment disagrees with the expected root or the comparable leaf count. Treat the payload as altered or incomplete.";
    case "private_content_unavailable":
      return "The public-only root did not match and the pack declares private content. Supply private_roots.json to verify the private commitment.";
    case "not_found_on_chain":
      return "The contract has no Merkle root for this KA at the selected state index.";
    case "unsupported_version":
      return "The pinned contract, ABI, or pack schema is not a supported version. The verifier fails closed.";
    case "invalid_ual":
      return "The UAL could not be parsed, uses an unsupported chain, has a zero author, overflows the packed identity, or is ambiguous.";
    case "data_unavailable":
      return "A payload, RPC response, or required input was missing, malformed, or unreachable. The verifier fails closed.";
  }
}

function setBusy(button: HTMLButtonElement, busy: boolean, label: string): void {
  button.disabled = busy;
  button.textContent = label;
  verifyUalButton.disabled = busy;
  verifyPackButton.disabled = busy || !currentPack;
}

function showMessage(text: string, tone: "ok" | "error"): void {
  message.textContent = text;
  message.className = `message ${tone}`;
  message.classList.remove("hidden");
}

function hideMessage(): void {
  message.classList.add("hidden");
  message.textContent = "";
}
