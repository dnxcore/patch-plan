import { Keypair, TransactionBuilder, type Transaction } from '@stellar/stellar-sdk';

/** Whoever pays for and signs a transaction: a test key, or a wallet. */
export interface Signer {
  publicKey: string;
  sign(transaction: Transaction, passphrase: string): Promise<Transaction>;
}

export function keySigner(secret: string): Signer {
  const pair = Keypair.fromSecret(secret);
  return {
    publicKey: pair.publicKey(),
    async sign(transaction) {
      transaction.sign(pair);
      return transaction;
    },
  };
}

/** Wraps a wallet that signs XDR, such as Freighter. */
export function walletSigner(
  publicKey: string,
  signXdr: (xdr: string, passphrase: string) => Promise<string>,
): Signer {
  return {
    publicKey,
    async sign(transaction, passphrase) {
      const signed = await signXdr(transaction.toXDR(), passphrase);
      return TransactionBuilder.fromXDR(signed, passphrase) as Transaction;
    },
  };
}
