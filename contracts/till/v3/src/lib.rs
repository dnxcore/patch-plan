//! Till, release 3, the security fix: a sale has to be for more than nothing.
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
        till_core::require_positive(&env, amount);
        till_core::record(&env, amount)
    }

    pub fn discount_sale(env: Env, amount: i128, percent: u32) -> Book {
        till_core::require_positive(&env, amount);
        let price = till_core::discounted(&env, amount, percent);
        till_core::require_positive(&env, price);
        till_core::record(&env, price)
    }

    pub fn leave(env: Env) {
        till_core::leave(&env);
    }
}
