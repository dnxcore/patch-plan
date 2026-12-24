import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import { ChainError, explain, type Target } from './errors.ts';
import type { Network } from './network.ts';
import type { Signer } from './signer.ts';

/** The one call a signature may cover, for transactions into code the author can change. */
export interface Only {
  contractId: string;
  method: string;
}

/**
 * Refuses a transaction that asks the signer to approve anything besides `only`. A release can
 * change what a till does when its owner rings up a sale, including asking the owner to pay.
 * Such a request shows up here, before anything is signed.
 */
export function assertOnly(transaction: Transaction, only: Only): void {
  const operation = transaction.operations[0];
  if (operation?.type !== 'invokeHostFunction') return;
  for (const entry of operation.auth ?? []) {
    const root = entry.rootInvocation;
    const call = root.function;
    const same =
      call.type === 'sorobanAuthorizedFunctionTypeContractFn' &&
      Address.fromScAddress(call.contractFn.contractAddress).toString() === only.contractId &&
      call.contractFn.functionName.toString() === only.method;
    if (!same || root.subInvocations.length > 0) {
      throw new ChainError(
        'Not signed. This till’s code asked you to approve more than the till call itself, ' +
          'such as moving your money. Nothing was sent.',
      );
    }
  }
}

export interface Sent {
  hash: string;
  /** The contract's return value, as plain JavaScript. */
  value: unknown;
}

const INCLUSION_FEE = String(Number(BASE_FEE) * 100);

export class Chain {
  readonly network: Network;
  readonly server: rpc.Server;

  constructor(network: Network) {
    this.network = network;
    this.server = new rpc.Server(network.rpcUrl, { allowHttp: network.name === 'local' });
  }

  private build(account: Account, operation: xdr.Operation): Transaction {
    return new TransactionBuilder(account, {
      fee: INCLUSION_FEE,
      networkPassphrase: this.network.passphrase,
    })
      .addOperation(operation)
      .setTimeout(90)
      .build();
  }

  /** Calls a function without sending a transaction. Nothing is signed or charged. */
  async view(contractId: string, method: string, args: xdr.ScVal[] = []): Promise<unknown> {
    const nobody = new Account(Keypair.random().publicKey(), '0');
    const call = new Contract(contractId).call(method, ...args);
    const result = await this.server.simulateTransaction(this.build(nobody, call));
    if (rpc.Api.isSimulationError(result)) throw explain(result.error, 'other');
    return result.result ? scValToNative(result.result.retval) : undefined;
  }

  /**
   * Simulates, signs and sends one operation, then waits for it to be in a ledger.
   *
   * A transaction is prepared against the ledger as it was a few seconds earlier. If it then
   * fails on the network (a shop renewed in between, say, so a release has one more tag to
   * write), nothing was applied, and it is safe to prepare it once more.
   */
  async send(signer: Signer, operation: xdr.Operation, target: Target, only?: Only): Promise<Sent> {
    for (let attempt = 1; ; attempt++) {
      const account = await this.server.getAccount(signer.publicKey);
      let prepared: Transaction;
      try {
        prepared = await this.server.prepareTransaction(this.build(account, operation));
      } catch (error) {
        throw explain(error instanceof Error ? error.message : String(error), target);
      }
      if (only) assertOnly(prepared, only);
      const signed = await signer.sign(prepared, this.network.passphrase);
      const sent = await this.server.sendTransaction(signed);
      if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
        if (attempt < 3) {
          await sleep(3000);
          continue;
        }
        throw new ChainError(`The network did not accept the transaction (${sent.status}).`);
      }
      const done = await this.server.pollTransaction(sent.hash, {
        attempts: 60,
        sleepStrategy: () => 1000,
      });
      if (done.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        return {
          hash: sent.hash,
          value: done.returnValue ? scValToNative(done.returnValue) : undefined,
        };
      }
      if (done.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
        throw new ChainError(`Still waiting for transaction ${sent.hash}. Reload before retrying.`);
      }
      if (attempt >= 2) throw new ChainError(`Transaction ${sent.hash} failed on the network.`);
    }
  }

  /** Creates and funds a test account. */
  async fund(publicKey: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        const response = await fetch(`${this.network.friendbotUrl}?addr=${publicKey}`);
        if (response.ok) break;
        // Friendbot answers 400 for an account that already has its money.
        if (await this.exists(publicKey)) return;
        throw new Error(`Friendbot answered ${response.status}`);
      } catch (error) {
        if (attempt >= 4) {
          throw new ChainError(`Could not fund a test account. ${String(error)}`);
        }
        await sleep(2000 * attempt);
      }
    }
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await this.exists(publicKey)) return;
      await sleep(1000);
    }
    throw new ChainError('The new test account did not appear on the network.');
  }

  async exists(publicKey: string): Promise<boolean> {
    try {
      await this.server.getAccount(publicKey);
      return true;
    } catch {
      return false;
    }
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
