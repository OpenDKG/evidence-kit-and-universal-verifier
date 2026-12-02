import {
  PackError,
  RpcClient,
  allChains,
  bytesToHex,
  findDigestLiterals,
  getChain,
  parseNQuads,
  parseUal,
  readOnChainState,
  readPack,
  resolveOnChainKaId,
  sha256Hex,
  verdictLabel,
  verdictTone,
  verify,
  verifyChainAndContract,
} from "@opendkg/evidence-core";
import type { PackContents, VerdictV1, VerdictStatus } from "@opendkg/evidence-core";
import type { C2paInspection } from "./c2pa.js";
import "./style.css";

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
};

const tabPack = $<HTMLButtonElement>("tab-pack");
const tabUal = $<HTMLButtonElement>("tab-ual");
const tabFingerprint = $<HTMLButtonElement>("tab-fingerprint");
const tabC2pa = $<HTMLButtonElement>("tab-c2pa");
const panelPack = $<HTMLDivElement>("panel-pack");
const panelUal = $<HTMLDivElement>("panel-ual");
const panelFingerprint = $<HTMLDivElement>("panel-fingerprint");
const panelC2pa = $<HTMLDivElement>("panel-c2pa");
const dropzone = $<HTMLDivElement>("dropzone");
const packFile = $<HTMLInputElement>("pack-file");
const packSummary = $<HTMLDivElement>("pack-summary");
const packRpc = $<HTMLInputElement>("pack-rpc");
const verifyPackButton = $<HTMLButtonElement>("verify-pack");
const loadSampleButton = $<HTMLButtonElement>("load-sample");
const ualInput = $<HTMLInputElement>("ual");
const payloadFile = $<HTMLInputElement>("payload-file");
const payloadText = $<HTMLTextAreaElement>("payload-text");
const privateRootsFile = $<HTMLInputElement>("private-roots-file");
const fpUal = $<HTMLInputElement>("fp-ual");
const fpFile = $<HTMLInputElement>("fp-file");
const fpPayloadFile = $<HTMLInputElement>("fp-payload-file");
const fpPrivateRootsFile = $<HTMLInputElement>("fp-private-roots-file");
const fpRpc = $<HTMLInputElement>("fp-rpc");
const fpStateIndex = $<HTMLInputElement>("fp-state-index");
const runFingerprintButton = $<HTMLButtonElement>("run-fingerprint");
const c2paFile = $<HTMLInputElement>("c2pa-file");
const c2paTrust = $<HTMLInputElement>("c2pa-trust");
const runC2paButton = $<HTMLButtonElement>("run-c2pa");
const loadC2paSampleButton = $<HTMLButtonElement>("load-c2pa-sample");
const ualRpc = $<HTMLInputElement>("ual-rpc");
const ualStateIndex = $<HTMLInputElement>("ual-state-index");
const loadHistoryButton = $<HTMLButtonElement>("load-history");
const historyField = $<HTMLLabelElement>("history-field");
const historySelect = $<HTMLSelectElement>("ual-history");
const verifyUalButton = $<HTMLButtonElement>("verify-ual");
const message = $<HTMLDivElement>("message");
const result = $<HTMLElement>("result");

let currentPack: PackContents | null = null;
let c2paRunId = 0;
const KNOWN_DEFAULT_RPCS = new Set(allChains().map((chain) => chain.defaultRpcUrl));

tabPack.addEventListener("click", () => selectTab("pack"));
tabUal.addEventListener("click", () => selectTab("ual"));
tabFingerprint.addEventListener("click", () => selectTab("fingerprint"));
tabC2pa.addEventListener("click", () => selectTab("c2pa"));

const tabButtons = [tabPack, tabUal, tabFingerprint, tabC2pa] as const;

function selectTab(tab: "pack" | "ual" | "fingerprint" | "c2pa"): void {
  const selected = {
    pack: tab === "pack",
    ual: tab === "ual",
    fingerprint: tab === "fingerprint",
    c2pa: tab === "c2pa",
  };
  tabPack.classList.toggle("active", selected.pack);
  tabUal.classList.toggle("active", selected.ual);
  tabFingerprint.classList.toggle("active", selected.fingerprint);
  tabC2pa.classList.toggle("active", selected.c2pa);
  tabPack.setAttribute("aria-selected", String(selected.pack));
  tabUal.setAttribute("aria-selected", String(selected.ual));
  tabFingerprint.setAttribute("aria-selected", String(selected.fingerprint));
  tabC2pa.setAttribute("aria-selected", String(selected.c2pa));
  tabPack.tabIndex = selected.pack ? 0 : -1;
  tabUal.tabIndex = selected.ual ? 0 : -1;
  tabFingerprint.tabIndex = selected.fingerprint ? 0 : -1;
  tabC2pa.tabIndex = selected.c2pa ? 0 : -1;
  panelPack.classList.toggle("hidden", !selected.pack);
  panelUal.classList.toggle("hidden", !selected.ual);
  panelFingerprint.classList.toggle("hidden", !selected.fingerprint);
  panelC2pa.classList.toggle("hidden", !selected.c2pa);
  hideMessage();
  result.classList.add("hidden");
  result.replaceChildren();
}

const tablist = document.querySelector<HTMLElement>(".tabs");
tablist?.addEventListener("keydown", (event) => {
  const index = tabButtons.indexOf(document.activeElement as (typeof tabButtons)[number]);
  if (index === -1) return;
  let next = index;
  if (event.key === "ArrowRight") next = (index + 1) % tabButtons.length;
  else if (event.key === "ArrowLeft") next = (index - 1 + tabButtons.length) % tabButtons.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tabButtons.length - 1;
  else return;
  event.preventDefault();
  const target = tabButtons[next];
  if (!target) return;
  target.focus();
  target.click();
});

selectTab("pack");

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
runFingerprintButton.addEventListener("click", () => void runFingerprint());
runC2paButton.addEventListener("click", () => {
  const file = c2paFile.files?.[0];
  if (!file) {
    showMessage("Choose a file with C2PA metadata.", "error");
    return;
  }
  void inspectC2paFile(file, file.name, c2paTrust.checked);
});
loadC2paSampleButton.addEventListener("click", () => void loadC2paSample());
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
    const chainConfig = getChain(currentPack.manifest.chain);
    const currentRpc = packRpc.value.trim();
    if (chainConfig && currentRpc.length > 0 && KNOWN_DEFAULT_RPCS.has(currentRpc)) {
      packRpc.value = chainConfig.defaultRpcUrl;
    }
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
    const verified = await verifyChainAndContract(client, identity.chain);
    const candidate = await resolveOnChainKaId(client, identity, verified);
    const state = await readOnChainState(client, identity.chain, candidate.kaId, { verified });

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
  const pasted = payloadText.value.trim();
  if (!file && !pasted) {
    showMessage("Choose a public N-Quads payload file or paste N-Quads text.", "error");
    return;
  }
  const stateIndexText = ualStateIndex.value.trim();
  if (stateIndexText && !/^(0|[1-9][0-9]*)$/.test(stateIndexText)) {
    showMessage("State index must be a non-negative integer, or empty for latest.", "error");
    return;
  }
  const stateIndex = stateIndexText ? Number(stateIndexText) : undefined;
  if (stateIndex !== undefined && !Number.isSafeInteger(stateIndex)) {
    showMessage("State index is too large.", "error");
    return;
  }

  setBusy(verifyUalButton, true, "Verifying…");
  try {
    const publicNq = file ? await file.text() : payloadText.value;
    const privateRoots = privateRootsFile.files?.[0]
      ? await readPrivateRoots(privateRootsFile.files[0])
      : undefined;

    const verdict = await verify({
      ual,
      publicNq,
      rpcUrl: rpc,
      payloadSource: "file",
      payloadPath: file ? file.name : "pasted-payload.nq",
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

async function runFingerprint(): Promise<void> {
  hideMessage();
  const ual = fpUal.value.trim();
  if (!ual) {
    showMessage("Enter a UAL.", "error");
    return;
  }
  const rpc = fpRpc.value.trim();
  if (!rpc) {
    showMessage("File fingerprint mode requires an RPC endpoint.", "error");
    return;
  }
  const file = fpFile.files?.[0];
  if (!file) {
    showMessage("Choose a file to fingerprint.", "error");
    return;
  }
  const payload = fpPayloadFile.files?.[0];
  if (!payload) {
    showMessage("Choose the public N-Quads payload.", "error");
    return;
  }
  const stateIndexText = fpStateIndex.value.trim();
  if (stateIndexText && !/^(0|[1-9][0-9]*)$/.test(stateIndexText)) {
    showMessage("State index must be a non-negative integer, or empty for latest.", "error");
    return;
  }
  const stateIndex = stateIndexText ? Number(stateIndexText) : undefined;
  if (stateIndex !== undefined && !Number.isSafeInteger(stateIndex)) {
    showMessage("State index is too large.", "error");
    return;
  }

  setButtonBusy(runFingerprintButton, true, "Hashing and verifying…");
  try {
    const buffer = await file.arrayBuffer();
    const digest = await hashSha256Hex(buffer);
    const publicNq = await payload.text();
    const privateRoots = fpPrivateRootsFile.files?.[0]
      ? await readPrivateRoots(fpPrivateRootsFile.files[0])
      : undefined;

    const verdict = await verify({
      ual,
      publicNq,
      rpcUrl: rpc,
      payloadSource: "file",
      payloadPath: payload.name,
      ...(privateRoots ? { privateRoots } : {}),
      ...(stateIndex !== undefined ? { stateIndex } : {}),
    });

    if (verdict.status !== "verified_on_chain") {
      renderVerdict(verdict);
      showMessage("KA was not verified on-chain; file fingerprint was not searched.", "error");
      return;
    }

    const search = findDigestLiterals(parseNQuads(publicNq), digest);
    renderFingerprintResult(digest, file.name, search, verdict);
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setButtonBusy(runFingerprintButton, false, "Hash file and search KA");
  }
}

function renderFingerprintResult(
  digest: string,
  fileName: string,
  search: ReturnType<typeof findDigestLiterals>,
  verdict: VerdictV1,
): void {
  const found = search.matches.length > 0;
  const card = document.createElement("article");
  card.className = `verdict ${found ? "green" : "amber"}`;

  const head = document.createElement("div");
  head.className = "verdict-head";
  const headText = document.createElement("div");
  const pill = document.createElement("span");
  pill.className = "status-pill";
  const dot = document.createElement("span");
  dot.className = "dot";
  pill.append(dot, document.createTextNode(found ? "Fingerprint literal found" : "Fingerprint not found"));
  const title = document.createElement("h2");
  title.textContent = found
    ? "The digest appears in the verified KA."
    : "No digest literal in the verified KA.";
  const lead = document.createElement("p");
  lead.textContent = found
    ? "A literal carrying this SHA-256 appears in the payload whose commitment was verified on-chain. This does not prove the file is authentic."
    : "The KA was verified on-chain, but its payload does not carry this digest. The file may still be authentic; this record simply does not bind it.";
  headText.append(pill, title, lead);
  head.append(headText);
  card.append(head);

  const body = document.createElement("div");
  body.className = "verdict-body";

  const rootPair = document.createElement("div");
  rootPair.className = "root-pair";
  rootPair.append(
    rootCard("File SHA-256", digest),
    rootCard("KA root", verdict.computed_root),
  );
  body.append(rootPair);

  const meta = document.createElement("dl");
  meta.className = "meta-grid";
  addMeta(meta, "File", fileName);
  addMeta(meta, "UAL", verdict.ual, true);
  addMeta(meta, "KA status", verdict.status);
  addMeta(meta, "State index", verdict.state_index === null ? "n/a" : String(verdict.state_index));
  addMeta(meta, "Contract", verdict.contract_version ?? "n/a");
  body.append(meta);

  if (found) {
    const list = document.createElement("div");
    list.className = "match-list";
    for (const match of search.matches) {
      const item = document.createElement("div");
      item.className = "match";
      const label = document.createElement("div");
      label.className = "label";
      label.textContent = `Match · ${match.format}`;
      const value = document.createElement("div");
      value.className = "value";
      value.textContent = `${match.subject} ${match.predicate} ${match.object}`;
      item.append(label, value);
      list.append(item);
    }
    body.append(list);
  }

  const warnings = document.createElement("ul");
  warnings.className = "warnings";
  const warning = document.createElement("li");
  warning.textContent = found
    ? "A matching digest is evidence that the digest is recorded, not that the file is the only file with that digest or that the publisher is honest."
    : "No reverse lookup is performed. Supply the exact KA that should carry the fingerprint.";
  warnings.append(warning);
  body.append(warnings);

  const details = document.createElement("details");
  details.className = "json-details";
  const summary = document.createElement("summary");
  summary.textContent = "Machine-readable fingerprint result";
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify({ sha256: digest, search, verification: verdict }, null, 2);
  details.append(summary, pre);
  body.append(details);

  card.append(body);
  result.replaceChildren(card);
  result.classList.remove("hidden");
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

async function loadC2paSample(): Promise<void> {
  hideMessage();
  setButtonBusy(loadC2paSampleButton, true, "Loading sample…");
  try {
    const response = await fetch(new URL("./fixtures/c2pa-sample.jpg", document.baseURI));
    if (!response.ok) throw new Error(`Could not fetch the C2PA sample: HTTP ${response.status}`);
    const blob = await response.blob();
    const file = new File([blob], "c2pa-sample.jpg", {
      type: blob.type || "image/jpeg",
    });
    await inspectC2paFile(
      file,
      "c2pa-sample.jpg (bundled C2PA sample)",
      c2paTrust.checked,
    );
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    setButtonBusy(loadC2paSampleButton, false, "Use public C2PA sample");
  }
}

async function hashSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (globalThis.crypto?.subtle) {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", buffer);
    return bytesToHex(new Uint8Array(digest));
  }
  return sha256Hex(new Uint8Array(buffer));
}

async function inspectC2paFile(
  file: File,
  label: string,
  verifyTrust: boolean,
): Promise<void> {
  const runId = ++c2paRunId;
  hideMessage();
  setButtonBusy(runC2paButton, true, "Reading C2PA…");
  try {
    const { inspectC2pa } = await import("./c2pa.js");
    const inspection = await inspectC2pa(file, { verifyTrust });
    if (runId !== c2paRunId) return;
    renderC2paResult(inspection, label, verifyTrust);
  } catch (error) {
    if (runId !== c2paRunId) return;
    showMessage(error instanceof Error ? error.message : String(error), "error");
  } finally {
    if (runId === c2paRunId) {
      setButtonBusy(runC2paButton, false, "Inspect C2PA");
    }
  }
}

function renderC2paResult(
  inspection: C2paInspection,
  label: string,
  trustEvaluated: boolean,
): void {
  const card = document.createElement("article");
  const body = document.createElement("div");
  body.className = "verdict-body";

  if (!inspection.found) {
    card.className = "verdict amber";
    const head = document.createElement("div");
    head.className = "verdict-head";
    const headText = document.createElement("div");
    const pill = document.createElement("span");
    pill.className = "status-pill";
    pill.append(document.createTextNode("No C2PA manifest"));
    const title = document.createElement("h2");
    title.textContent = "This file has no C2PA manifest.";
    const lead = document.createElement("p");
    lead.textContent = "C2PA is separate from DKG anchoring. The file may still be a valid DKG payload; this tab only reports content credentials.";
    headText.append(pill, title, lead);
    head.append(headText);
    card.append(head);
    body.append(metaBlock([["File", label]]));
    card.append(body);
    result.replaceChildren(card);
    result.classList.remove("hidden");
    card.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const store = inspection.store;
  const manifests = store.manifests ?? {};
  const active = store.active_manifest
    ? manifests[store.active_manifest]
    : undefined;
  const manifest = active ?? Object.values(manifests)[0];
  const state = store.validation_state ?? "unknown";
  const valid = state === "Valid" || state === "Trusted";
  const tone = state === "Invalid" ? "red" : state === "Trusted" ? "green" : valid ? "blue" : "amber";
  card.className = `verdict ${tone}`;

  const head = document.createElement("div");
  head.className = "verdict-head";
  const headText = document.createElement("div");
  const pill = document.createElement("span");
  pill.className = "status-pill";
  const dot = document.createElement("span");
  dot.className = "dot";
  pill.append(dot, document.createTextNode(
    state === "Invalid" ? "C2PA validation failed" : "C2PA manifest found",
  ));
  const title = document.createElement("h2");
  title.textContent = state === "Invalid"
    ? "C2PA validation failed."
    : state === "Trusted"
      ? "C2PA manifest is trusted."
      : state === "Valid"
        ? (trustEvaluated
            ? "Signature valid; signer not in the configured trust list."
            : "Signature valid; trust list not configured.")
        : "C2PA manifest present.";
  const lead = document.createElement("p");
  lead.textContent = "C2PA content credentials are a separate check from DKG anchoring. A valid signature is not proof of factual truth, publisher honesty, or a trusted signer.";
  headText.append(pill, title, lead);
  head.append(headText);
  card.append(head);

  const signature = manifest?.signature_info;
  const rootPair = document.createElement("div");
  rootPair.className = "root-pair";
  rootPair.append(
    rootCard("Validation state", state),
    rootCard("Signer", signature?.common_name ?? signature?.issuer ?? "unknown"),
  );
  body.append(rootPair);

  const meta = document.createElement("dl");
  meta.className = "meta-grid";
  addMeta(meta, "File", label);
  addMeta(meta, "Manifest title", manifest?.title ?? "n/a");
  addMeta(meta, "Format", manifest?.format ?? "n/a");
  addMeta(meta, "Claim generator", manifest?.claim_generator ?? "n/a");
  addMeta(meta, "Trust evaluation", trustEvaluated ? "official C2PA list" : "not configured");
  addMeta(meta, "Signature algorithm", signature?.alg ?? "n/a");
  addMeta(meta, "Certificate serial", signature?.cert_serial_number ?? "n/a", true);
  addMeta(meta, "Ingredients", String(manifest?.ingredients?.length ?? 0));
  const actions = c2paActions(manifest);
  addMeta(meta, "Actions", String(actions.length));
  body.append(meta);

  if (actions.length > 0) {
    const list = document.createElement("div");
    list.className = "match-list";
    for (const action of actions) {
      const item = document.createElement("div");
      item.className = "match";
      const labelNode = document.createElement("div");
      labelNode.className = "label";
      const sourceType = action.digitalSourceType ?? "";
      const isAiSource =
        /trainedAlgorithmic|algorithmicMedia|ai_generative/i.test(sourceType);
      labelNode.textContent = isAiSource
        ? "Action · AI-generated source"
        : "Action";
      const value = document.createElement("div");
      value.className = "value";
      value.textContent = `${action.action ?? "unknown"}${action.digitalSourceType ? ` · ${action.digitalSourceType}` : ""}`;
      item.append(labelNode, value);
      list.append(item);
    }
    body.append(list);
  }

  if (store.validation_status && store.validation_status.length > 0) {
    const list = document.createElement("div");
    list.className = "match-list";
    for (const status of store.validation_status) {
      const item = document.createElement("div");
      item.className = "match";
      const labelNode = document.createElement("div");
      labelNode.className = "label";
      labelNode.textContent = `Validation · ${status.code}`;
      const value = document.createElement("div");
      value.className = "value";
      value.textContent = status.explanation ?? "no explanation";
      item.append(labelNode, value);
      list.append(item);
    }
    body.append(list);
  }

  const warnings = document.createElement("ul");
  warnings.className = "warnings";
  for (const text of [
    "C2PA verification may trigger OCSP/CRL network requests.",
    trustEvaluated
      ? "Trust was evaluated against the official C2PA list; OCSP/CRL requests may have been made."
      : "This viewer does not configure a trust list; a valid signature does not mean the signer is trusted.",
    "C2PA evidence is separate from the DKG Merkle commitment.",
  ]) {
    const item = document.createElement("li");
    item.textContent = text;
    warnings.append(item);
  }
  body.append(warnings);

  const details = document.createElement("details");
  details.className = "json-details";
  const summary = document.createElement("summary");
  summary.textContent = "Raw C2PA manifest store";
  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(store, null, 2);
  details.append(summary, pre);
  body.append(details);

  card.append(body);
  result.replaceChildren(card);
  result.classList.remove("hidden");
  card.scrollIntoView({ behavior: "smooth", block: "start" });
}

function c2paActions(manifest: { assertions?: Array<{ label?: string; data?: unknown }> } | undefined): Array<{
  action?: string;
  digitalSourceType?: string;
}> {
  const actions: Array<{ action?: string; digitalSourceType?: string }> = [];
  for (const assertion of manifest?.assertions ?? []) {
    if (!String(assertion.label ?? "").includes("c2pa.actions")) continue;
    if (!assertion.data || typeof assertion.data !== "object") continue;
    const data = assertion.data as {
      actions?: Array<{ action?: string; digitalSourceType?: string }>;
    };
    if (Array.isArray(data.actions)) {
      actions.push(...data.actions);
    }
  }
  return actions;
}

function metaBlock(rows: Array<[string, string]>): HTMLElement {
  const meta = document.createElement("dl");
  meta.className = "meta-grid";
  for (const [label, value] of rows) addMeta(meta, label, value);
  return meta;
}

function setButtonBusy(button: HTMLButtonElement, busy: boolean, label: string): void {
  button.disabled = busy;
  button.textContent = label;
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
    selectTab("pack");
    loadPackBytes(new Uint8Array(await response.arrayBuffer()), "labstrail-ka-58.pack.zip");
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
  addMeta(
    meta,
    "Payload",
    `${verdict.payload.source} (${verdict.payload.path}) · ${verdict.payload.triple_count} triples · ${verdict.payload.blank_nodes_skolemized} blank nodes`,
  );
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
