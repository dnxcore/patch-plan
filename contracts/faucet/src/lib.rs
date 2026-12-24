//! The demo's money: a faucet for TUSD, a test dollar that is worth nothing.
//!
//! This contract is the administrator of the TUSD asset contract, so anyone can get test money
//! without an issuer key sitting in the web page. It stands in for Circle's test USDC, whose
//! faucet needs a person. It is not part of the product: a real release contract is constructed
//! with a real USDC address.
#![no_std]

use soroban_sdk::{contract, contractimpl, contracttype, token::StellarAssetClient, Address, Env};

/// 1,000 TUSD, in the asset's seven decimal places.
const CLAIM: i128 = 1_000 * 10_000_000;

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 150 * DAY_LEDGERS;
const TTL_EXTEND_TO: u32 = 170 * DAY_LEDGERS;

#[contracttype]
enum Key {
    Token,
}

#[contract]
pub struct Faucet;

#[contractimpl]
impl Faucet {
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&Key::Token, &token);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Open a TUSD trustline for `to` if it has none, then send it 1,000 TUSD.
    pub fn claim(env: Env, to: Address) {
        to.require_auth();
        // Present from the constructor on.
        let token: Address = env.storage().instance().get(&Key::Token).unwrap();
        let asset = StellarAssetClient::new(&env, &token);
        asset.trust(&to);
        asset.mint(&to, &CLAIM);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }
}
