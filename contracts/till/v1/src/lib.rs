//! Till, release 1: ring up sales.
//!
//! It has one flaw on purpose, for release 3 to fix: a sale may be zero or negative, so whoever
//! holds the owner's key can quietly shave the day's total.
#![no_std]

use soroban_sdk::{contract, contractimpl, Address, Env, String};
use till_core::{Book, Setup};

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
        till_core::record(&env, amount)
    }

    pub fn leave(env: Env) {
        till_core::leave(&env);
    }
}
