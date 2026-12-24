import { Networks } from '@stellar/stellar-sdk';

export type NetworkName = 'testnet' | 'local';

export interface Network {
  name: NetworkName;
  passphrase: string;
  rpcUrl: string;
  friendbotUrl: string;
  /** A block explorer, where there is one. */
  explorerUrl: string | null;
}

export const NETWORKS: Record<NetworkName, Network> = {
  testnet: {
    name: 'testnet',
    passphrase: Networks.TESTNET,
    rpcUrl: 'https://soroban-testnet.stellar.org',
    friendbotUrl: 'https://friendbot.stellar.org',
    explorerUrl: 'https://stellar.expert/explorer/testnet',
  },
  local: {
    name: 'local',
    passphrase: Networks.STANDALONE,
    rpcUrl: 'http://localhost:8000/rpc',
    friendbotUrl: 'http://localhost:8000/friendbot',
    explorerUrl: null,
  },
};
