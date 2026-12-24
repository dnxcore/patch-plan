// Freighter, for owners who would rather sign with their own wallet.
import {
  getNetworkDetails,
  isConnected,
  requestAccess,
  signTransaction,
} from '@stellar/freighter-api';
import { walletSigner, type Signer } from './chain/signer.ts';
import { chain } from './config.ts';

async function signXdr(address: string, xdr: string, passphrase: string): Promise<string> {
  const signed = await signTransaction(xdr, { networkPassphrase: passphrase, address });
  if (signed.error) throw new Error(`Freighter did not sign: ${signed.error.message}`);
  return signed.signedTxXdr;
}

export function freighterSigner(address: string): Signer {
  return walletSigner(address, (xdr, passphrase) => signXdr(address, xdr, passphrase));
}

export async function connectFreighter(): Promise<string> {
  const present = await isConnected();
  if (present.error || !present.isConnected) {
    throw new Error('Freighter was not found in this browser. Test keys work without it.');
  }
  const access = await requestAccess();
  if (access.error) throw new Error(`Freighter said no: ${access.error.message}`);
  const details = await getNetworkDetails();
  if (details.error || details.networkPassphrase !== chain.network.passphrase) {
    throw new Error(`Switch Freighter to ${chain.network.name}, then connect again.`);
  }
  return access.address;
}
