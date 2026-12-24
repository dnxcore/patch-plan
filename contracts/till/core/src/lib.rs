//! What every till version shares: the stored data and the exit door.
//!
//! The stored data never changes shape between versions, which is why a release can swap the code
//! under a live till without a migration.
#![no_std]

use soroban_sdk::{
    contractclient, contracterror, contracttype, panic_with_error, symbol_short, Address,
    ContractExecutable, Env, Executable, String, Symbol,
};

const SETUP: Symbol = symbol_short!("setup");
const BOOK: Symbol = symbol_short!("book");

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 150 * DAY_LEDGERS;
const TTL_EXTEND_TO: u32 = 170 * DAY_LEDGERS;

/// The only thing a till ever asks of the release contract.
#[contractclient(name = "FleetClient")]
pub trait Fleet {
    fn leave(env: Env, name: String);
}

/// Who the till belongs to. Written once, by the constructor.
#[contracttype]
#[derive(Clone)]
pub struct Setup {
    pub release: Address,
    pub owner: Address,
    pub name: String,
}

/// The sales book: the data that has to survive every release.
#[contracttype]
#[derive(Clone, Default)]
pub struct Book {
    pub sales: u32,
    pub total: i128,
    pub last: i128,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum TillError {
    /// Since version 3: a sale must be for more than nothing.
    BadAmount = 1,
    /// A discount is between 1 and 90 percent.
    BadDiscount = 2,
}

pub fn init(env: &Env, release: Address, owner: Address, name: String) {
    let setup = Setup {
        release,
        owner,
        name,
    };
    env.storage().instance().set(&SETUP, &setup);
    keep_alive(env);
}

pub fn setup(env: &Env) -> Setup {
    // Present from the constructor on, and nothing removes it.
    env.storage().instance().get(&SETUP).unwrap()
}

pub fn book(env: &Env) -> Book {
    env.storage().instance().get(&BOOK).unwrap_or_default()
}

/// Ring up a sale. Only the shop owner can.
pub fn record(env: &Env, amount: i128) -> Book {
    setup(env).owner.require_auth();
    let mut book = book(env);
    book.sales += 1;
    book.total += amount;
    book.last = amount;
    env.storage().instance().set(&BOOK, &book);
    keep_alive(env);
    book
}

pub fn require_positive(env: &Env, amount: i128) {
    if amount <= 0 {
        panic_with_error!(env, TillError::BadAmount);
    }
}

/// The price after `percent` off.
pub fn discounted(env: &Env, amount: i128, percent: u32) -> i128 {
    if !(1..=90).contains(&percent) {
        panic_with_error!(env, TillError::BadDiscount);
    }
    amount * i128::from(100 - percent) / 100
}

/// The owner's way out: stop following the tag and keep running the code in force right now.
///
/// After this the release contract has no power over the till, because the till no longer refers
/// to anything the release contract can change. A later release can only take this function away
/// from tills that are still following it.
pub fn leave(env: &Env) {
    let setup = setup(env);
    setup.owner.require_auth();
    let here = env.current_contract_address();
    if let Some(Executable::Wasm(code)) = here.executable() {
        env.deployer()
            .update_current_contract(ContractExecutable::Wasm(code));
    }
    FleetClient::new(env, &setup.release).leave(&setup.name);
}

fn keep_alive(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
