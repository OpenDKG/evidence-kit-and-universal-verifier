import type { ChainConfig, ChainConfigMap } from "./types.js";

function chain(config: Omit<ChainConfig, "legacyStorageAddresses"> & {
  legacyStorageAddresses: readonly string[];
}): ChainConfig {
  return Object.freeze({
    ...config,
    legacyStorageAddresses: new Set(config.legacyStorageAddresses.map((value) => value.toLowerCase())),
  });
}

/**
 * Pinned against OriginTrail/dkg v10.1.3 (commit 4e3c028abd64dc752a7b2c5dc1d214481d8a375f).
 * Source: packages/evm-module/deployments/*.json.
 */
export const CHAINS: ChainConfigMap = Object.freeze({
  "base:8453": chain({
    chainId: "base:8453",
    evmChainId: 8453,
    name: "Base Mainnet",
    dkgKnowledgeAssets: "0x80738050893C3E769560331C8FD63A421b340D46",
    knowledgeAssetsLifecycle: "0x38b54901f0ADE112Fd9002024dbdd0DB3D7321B5",
    legacyStorageAddresses: [
      "0x80738050893c3e769560331c8fd63a421b340d46",
      "0x38b54901f0ade112fd9002024dbdd0db3d7321b5",
    ],
    defaultRpcUrl: "https://mainnet.base.org",
    explorerUrl: "https://basescan.org",
  }),
  "base:84532": chain({
    chainId: "base:84532",
    evmChainId: 84532,
    name: "Base Sepolia",
    dkgKnowledgeAssets: "0x2B2e1bCB7C52A1587264e01F6B53782d791e6FA0",
    knowledgeAssetsLifecycle: "0x835F921A0fC8D6365C34A0bB9b37D10C98C1B8c3",
    legacyStorageAddresses: [
      "0x2b2e1bcb7c52a1587264e01f6b53782d791e6fa0",
      "0x835f921a0fc8d6365c34a0bb9b37d10c98c1b8c3",
    ],
    defaultRpcUrl: "https://sepolia.base.org",
    explorerUrl: "https://sepolia.basescan.org",
  }),
  "gnosis:100": chain({
    chainId: "gnosis:100",
    evmChainId: 100,
    name: "Gnosis Mainnet",
    dkgKnowledgeAssets: "0x80738050893C3E769560331C8FD63A421b340D46",
    knowledgeAssetsLifecycle: "0x38b54901f0ADE112Fd9002024dbdd0DB3D7321B5",
    legacyStorageAddresses: [
      "0x80738050893c3e769560331c8fd63a421b340d46",
      "0x38b54901f0ade112fd9002024dbdd0db3d7321b5",
    ],
    defaultRpcUrl: "https://rpc.gnosischain.com",
    explorerUrl: "https://gnosisscan.io",
  }),
});

export function getChain(chainId: string, chains: ChainConfigMap = CHAINS): ChainConfig | undefined {
  return chains[chainId];
}

export function allChains(chains: ChainConfigMap = CHAINS): ChainConfig[] {
  return Object.values(chains);
}
