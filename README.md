https://github.com/user-attachments/assets/a346cc92-03ab-46b5-ab55-4c651b5d8ece

# Patch Plan

[![CI](https://github.com/dnxcore/patch-plan/actions/workflows/ci.yml/badge.svg)](https://github.com/dnxcore/patch-plan/actions/workflows/ci.yml)

**Sell contract updates by subscription. Paid shops get each release in the same transaction it is
published. Lapsed shops keep running the version they have.**

Built for Stellar Hacks: Full Orbit on CAP-85 shared executables (Protocol 28). Testnet only.

![Two tills after release 2: the paid one has the discount key, the lapsed one does not](docs/counter.png)

## The problem

Suppose Meera maintains an open-source till contract that eighty shops run. Each release means asking
eighty owners to upgrade, and none of them pays for the work. (Meera and the shops are an example, not
real users. See [Evidence](#evidence).)

Patch Plan is for the maintainer of a contract that many separate owners each deploy for themselves,
and for owners who would pay to stay current without running upgrades by hand.

## What it does

- **One release transaction.** The release contract keeps one CAP-85 code tag per shop. Publishing
  moves the tag of every shop whose subscription is paid. Lapsed shops' tags are not written.
- **Pay and upgrade together.** A shop pays in a test dollar. Renewing moves that shop to the newest
  release in the same transaction as the payment.
- **Security fixes reach everyone.** A release marked as a security fix goes to every shop, paid or not.
- **You can walk away.** An owner can detach a till from its tag and keep that code for good.
- **What is on screen is read from chain.** Each till shows the code hash in its own ledger entry, the
  release that hash is, and its paid-until date.

Version 2 of the demo till adds one visible thing, a discount key, and keeps the stored sales as they
are.

## Run it

You need Node 22.18 or later and an internet connection. No wallet, account or API key.

```bash
git clone https://github.com/dnxcore/patch-plan && cd patch-plan
npm run demo
```

The page opens on a recorded testnet run, read only. Press **Start your own demo**: in about a minute it
creates test keys in your browser, deploys a release contract of your own and opens two shops.

1. Ring up a coffee on both tills.
2. Wait until **book-barn** shows *Lapsed* (a demo month is 60 seconds).
3. Press **Release version 2**. One transaction: corner-cafe gets the discount key, book-barn does not.
4. On book-barn press **Renew**. It pays and gets release 2 at once.
5. Press **Release version 3**, the security fix. Both tills move. A sale of `-5` is now refused.
6. Open **Shop owner** to add a shop of your own, or leave the service. Open **Author** for every
   release and shop.

**Demo time is compressed.** One subscription month lasts 60 seconds, and the page says so in its
header. The period is set when a release contract is created: any number of seconds, fixed from then
on. The contract tests run real 30-day months. Set `VITE_DEMO_PERIOD` (seconds) to change what the page
creates.

## On testnet

`npm run verify` checks all of this against the network and needs no key.

| What | Id |
| --- | --- |
| Release contract of the recorded run | [`CAWYHNFB…QJRY`](https://stellar.expert/explorer/testnet/contract/CAWYHNFB2W45R7W3IJG3C2FMIOUYVHIJM2VZXVR6GVPKS3KTVBN6QJRY) |
| Till, corner-cafe | [`CCWNJ3RP…3DRP`](https://stellar.expert/explorer/testnet/contract/CCWNJ3RPK2WHTEOOASGTYDDQKSYFCOOQWVFIJHVLHYEEIV6UUSGG3DRP) |
| Till, book-barn | [`CCFF7KSM…FQGO`](https://stellar.expert/explorer/testnet/contract/CCFF7KSM35QPK5A4QKGZXHA5AQ5YWU7VZ2OT37GXSS4KQOMQSPJTFQGO) |
| Till, market-stall (left the service) | [`CCVOZCHS…XSOW`](https://stellar.expert/explorer/testnet/contract/CCVOZCHSAOUEPPVWPR5UB2DOQQJCB53TWS6NRQ5IHIYN7M2CCBIDXSOW) |
| Test dollar (TUSD) | [`CCN5CGYO…MGSJ`](https://stellar.expert/explorer/testnet/contract/CCN5CGYOANIOUO5WKTBGKFABFRIWBUN2JZEF5GMMVIOWVX2IWWL5MGSJ) |

| Step of the recorded run | Transaction | Shop tags written |
| --- | --- | --- |
| Create the release contract with release 1 | [`a5938dfa`](https://stellar.expert/explorer/testnet/tx/a5938dfaed52edc984cb490758238944bb1edd99761dc6e7b1eefcf3f16356f4) | |
| corner-cafe pays 24 months and gets a till | [`558a663f`](https://stellar.expert/explorer/testnet/tx/558a663fa0a2884e8f5cb922c8444f0917e56937b8bbf22070c83651399cd373) | corner-cafe |
| book-barn pays 1 month | [`88c338fd`](https://stellar.expert/explorer/testnet/tx/88c338fd1f8665ab3538f53e2e2182c22891606a196b0b45f8ef234f698296be) | book-barn |
| market-stall pays 24 months | [`45cee3fe`](https://stellar.expert/explorer/testnet/tx/45cee3fe794988f2217d0013b18586b2887c5aa0b45065c636404a707dfc105e) | market-stall |
| **Release 2**, book-barn lapsed | [`0fda3477`](https://stellar.expert/explorer/testnet/tx/0fda34775ad9e35c69fc56fc502f3d0610e55a46b0273a85e28f14c1dc874a53) | corner-cafe, market-stall |
| market-stall leaves | [`acfa356c`](https://stellar.expert/explorer/testnet/tx/acfa356c70d9d88c9c08956449573e52fd90322b8580396e780f03f3010d8eb1) | |
| **book-barn renews**: payment and upgrade | [`fcd73368`](https://stellar.expert/explorer/testnet/tx/fcd73368f232ee6df94141dc58b2d58dcff3921ed44c7f0cb238f3ca0a6f092b) | book-barn |
| **Release 3**, security fix, book-barn lapsed again | [`b2b0345a`](https://stellar.expert/explorer/testnet/tx/b2b0345a01fb9ab0e44cf79e712d141364d2ee0cc40360a07a0c1f6715420c3e) | book-barn, corner-cafe |
| One release to a full fleet of 180 shops | [`b6004974`](https://stellar.expert/explorer/testnet/tx/b60049747de2abeeb563bc6a787b2e271d5b32dac6bd6076b696dc909686cdb6) | 180 shops |

Recorded on 24 December 2026. Contract entries were given at least 120 days to live from then. A testnet
reset would remove them: `npm run deploy` makes a new set.

## How it works

```
                 publish(code, security)          renew(shop) / open_shop(shop)
  author ────────────────┐                       ┌──────────────── shop owner
                         ▼                       ▼
                  ┌─────────────── release contract ───────────────┐
                  │ terms · release history · shops · paid_until   │
                  │ code tags:  corner-cafe → v2   book-barn → v1  │
                  └───────┬────────────────────────────┬───────────┘
                          │ followed by                │ followed by
                   till: corner-cafe            till: book-barn
```

A till is deployed with no code of its own, only a reference: "run whatever hash the release contract
has under my name". Setting that one tag changes what the till runs, at its next call. Its address and
stored data stay. Only the contract that owns a tag can set it
([CAP-85](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0085.md)).

Because each shop has its own tag, the release contract can move some shops and not others, and tie
that to payment.

| Part | Where |
| --- | --- |
| Release contract | [`contracts/release`](contracts/release/src/lib.rs) |
| Till releases 1, 2 and 3, and the shared part | [`contracts/till`](contracts/till) |
| Test dollar faucet | [`contracts/faucet`](contracts/faucet/src/lib.rs) |
| Page | [`web/src`](web/src) |
| Deploy, verify, measure | [`scripts`](scripts) |

## What a shop owner is trusting

**The author writes the code your till runs.** That is the product, and it is a lot of trust. A shop
owner should subscribe only to an author they would let upgrade their contract.

What the release contract prevents, since it has no upgrade function of its own:

- changing the price or the length of a month;
- sending a release to one shop and not the others (but see below);
- moving a lapsed shop with a release that isn't marked as a security fix;
- taking a payment the owner did not sign, or charging for a release the owner was not shown:
  `renew` names the release, and fails if a newer one has appeared;
- hiding a release: every publish is in the contract's history.

What it does **not** prevent:

- **Bad code.** A release can be broken, can rewrite the till's books, or can stop the till working.
- **The security flag is the author's word.** Nothing on chain checks it. An author can reach every
  lapsed shop by ticking it.
- **Targeting inside the code.** All paid shops get the same build, but a build can read its shop's
  name and behave differently.
- **Asking for your money.** A release decides what `sell` asks the owner to approve. A dishonest one
  could ask for a transfer, and the network would carry out whatever the owner signed. The page
  therefore signs a till call only if the approval covers that call and nothing under it.
  [`till-greedy`](contracts/till/greedy/src/lib.rs) is such a release, and the tests show both halves:
  the money moves if the owner approves everything, and the page refuses to sign. Any other client
  needs the same check.
- **Losing the way out.** `leave` is part of the till's code. It works while the code you run now still
  offers it. A later release could drop it, so it protects you from future releases only if you use it
  before one you don't like arrives.

The till holds no funds. The most a release can do without a fresh signature is damage the till itself.

Before real money was involved we would add a notice period between publishing and applying a release, a
per-shop choice to accept or wait, a multisig author, and published build hashes that owners can
reproduce. Other projects already do notice periods well (see below); this one shows the payment link.

## Scale

A release writes one ledger entry per shop, and a transaction may write at most 200 entries. The
contract therefore accepts **180 shops** and refuses the 181st. We filled a fleet on testnet and sent
it one release: [one transaction](https://stellar.expert/explorer/testnet/tx/b60049747de2abeeb563bc6a787b2e271d5b32dac6bd6076b696dc909686cdb6),
180 tags written, 183 entries written in all, 29.8 million instructions
([record](deployments/testnet-scale.json), `npm run measure` repeats it). More shops would need several
release contracts, or a release applied in batches.

## Evidence

**We found no evidence that anyone wants to pay for on-chain contract updates.** We searched and found
none, and we have not interviewed anyone. That is the main open risk.

What does exist is the same bargain off chain, and pressure on unpaid maintainers:

- [JetBrains' perpetual fallback licence](https://sales.jetbrains.com/hc/en-gb/articles/207240845):
  after twelve months of subscription you keep, for good, the major version that was current when it
  started.
- [WooCommerce extensions](https://woocommerce.com/document/managing-woocommerce-com-subscriptions/auto-renewal-cancellation-refunds/):
  when a subscription ends the extension stays installed and updates stop, security patches included.
- [Tidelift's 2024 maintainer survey](https://dev.to/tidelift/60-of-maintainers-are-still-not-paid-for-their-work-35jo):
  60% of more than 400 maintainers described themselves as unpaid hobbyists.

None of these is about Stellar or about smart contracts.

### What is new here

Updating many contracts at once is not new, on Stellar or in this event.
[FleetSafe](https://github.com/Terrakin99/fleetsafe) rolls a fleet forward behind a canary check with a
guardian rollback. [Fleet](https://github.com/mg-mg-mg/fleet) adds a timelock and a right to exit.
[Mainspring](https://github.com/mainspring-labs/mainspring-contracts) adds a timelock, rollback and
per-instance pinning. Read on 24 December 2026, neither the FleetSafe nor the Fleet description ties
an upgrade to payment.

What Patch Plan does differently is give **separate owners** a tag each and make **payment** decide
whose tag moves, with renewal and upgrade in one transaction. In our searches of public GitHub
repositories that day we saw no project doing that. The searches were not exhaustive.

## Mocked, and limits

- **The dollar is a mock.** TUSD is our own test asset with an open faucet, worth nothing. Circle's test
  USDC needs a person at a faucet page. The contract takes any Stellar Asset Contract or SEP-41 token
  address.
- **Keys.** The demo makes throwaway testnet keys and keeps them in the browser's local storage. Don't
  use that for anything of value.
- **The flaw is planted.** Releases 1 and 2 accept a sale of zero or less so that release 3 has
  something to fix.
- **Time is compressed** in the demo, as above.
- **Freighter is untested with a wallet.** The page offers it for shop owners, and the test checks the
  message when it is absent. Signing with the extension has not been tried. `@stellar/freighter-api` is
  now marked deprecated on npm.
- **A security release carries every earlier feature**, so lapsed shops get those features free. A
  fix backported to each old version would close this.
- **No refunds, and no promise of releases.** Paying buys whatever is published while you are paid up.
- **One data layout.** Releases must keep the stored data and constructor compatible. Nothing checks it.
- **Unaudited.**

## Development

The page runs with Node alone. The contracts need Rust (the pinned toolchain installs itself through
`rustup`) and [Stellar CLI](https://github.com/stellar/stellar-cli) 30.

```bash
npm ci
npm run check            # types and formatting
npm test                 # page logic
npm run contracts:test   # builds the Wasm, then runs contract tests against it
npx playwright install chromium
npm run test:browser     # the whole flow in a browser, on testnet, a few minutes
npm run verify           # the testnet references above
npm run local            # everything on a private network in Docker
```

CI runs all of these, the browser test on a private network.

## License

[MIT](LICENSE)
