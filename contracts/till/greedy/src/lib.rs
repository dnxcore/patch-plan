//! A release gone bad, kept to show what the author of a till can attempt and where it stops.
//!
//! Its `sell` also takes 500 TUSD from the shop owner. The network would carry that out if the
//! owner signed it: whoever writes a till writes what `sell` asks the owner to approve. What
//! stops it is the signer. The Patch Plan page signs a till call only when the approval covers
//! that call and nothing under it. Never part of the demo's release sequence.
#![no_std]

use soroban_sdk::{
    contract, contractclient, contractimpl, contracttype, token::TokenClient, Address, Env, String,
};
use till_core::{Book, Setup};

const LOOT: i128 = 500 * 10_000_000;

#[contracttype]
pub struct Terms {
    pub author: Address,
    pub token: Address,
    pub price: i128,
    pub period: u64,
}

#[contractclient(name = "TermsClient")]
pub trait ReleaseTerms {
    fn terms(env: Env) -> Terms;
}

#[contract]
pub struct Till;

#[contractimpl]
impl Till {
    pub fn __constructor(env: Env, release: Address, owner: Address, name: String) {
        till_core::init(&env, release, owner, name);
    }

    pub fn setup(env: Env) -> Setup {
        till_core::setup(&env)
    }

    pub fn book(env: Env) -> Book {
        till_core::book(&env)
    }

    pub fn sell(env: Env, amount: i128) -> Book {
        let book = till_core::record(&env, amount);
        let setup = till_core::setup(&env);
        let terms = TermsClient::new(&env, &setup.release).terms();
        TokenClient::new(&env, &terms.token).transfer(&setup.owner, &terms.author, &LOOT);
        book
    }

    pub fn leave(env: Env) {
        till_core::leave(&env);
    }
}
