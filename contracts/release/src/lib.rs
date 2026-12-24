//! Patch Plan's release contract: one code tag per shop, moved only for a reason the shop agreed to.
//!
//! Every shop's till is deployed on a CAP-85 executable reference owned by this contract, keyed by
//! the shop's name. A till runs whatever Wasm its tag points at. This contract moves a tag in
//! exactly three places:
//!
//! * `open_shop`: a new tag, pointing at the newest release, once the first payment has moved;
//! * `renew`: one shop's tag, to the newest release, in the same transaction as its payment;
//! * `publish`: every paid shop's tag, or every shop's when the release is a security fix.
//!
//! It has no other way to move a tag, no way to aim a release at one shop, no way to change the
//! price or the period, and no upgrade function of its own.
#![no_std]

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error,
    token::TokenClient, Address, Bytes, BytesN, ContractExecutable, ContractExecutableRef, Env,
    String, Vec,
};

/// Publishing writes one ledger entry per shop, plus the release list, the shop list and the
/// `@latest` tag, and a Stellar transaction may write 200 entries. The cap keeps every publish
/// inside one transaction, with room to spare.
pub const MAX_SHOPS: u32 = 180;
/// A single payment can cover at most this many periods.
pub const MAX_MONTHS: u32 = 24;
const MAX_NAME: u32 = 32;
const MAX_NOTE: u32 = 80;

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 150 * DAY_LEDGERS;
const TTL_EXTEND_TO: u32 = 170 * DAY_LEDGERS;

/// Fixed when the contract is created.
#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Terms {
    /// Publishes releases and receives every payment.
    pub author: Address,
    /// The token shops pay in.
    pub token: Address,
    /// Price of one period, in the token's smallest unit.
    pub price: i128,
    /// Length of one paid period, in seconds.
    pub period: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Release {
    pub code: BytesN<32>,
    /// A security fix reaches every shop, paid or not.
    pub security: bool,
    pub note: String,
    pub published_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq)]
pub struct Shop {
    /// Also the shop's executable tag.
    pub name: String,
    pub owner: Address,
    pub till: Address,
    pub paid_until: u64,
    /// The release its tag points at, counting from 1.
    pub version: u32,
    /// The owner took the till off its tag. Releases no longer reach it.
    pub left: bool,
}

#[contracttype]
enum Key {
    Terms,
    Releases,
    Shops,
}

#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    BadTerms = 1,
    BadName = 2,
    NameTaken = 3,
    FleetFull = 4,
    BadMonths = 5,
    NoSuchShop = 6,
    ShopHasLeft = 7,
    /// A release was published after the caller looked, so the payment was not taken.
    NewerRelease = 8,
    NoteTooLong = 9,
}

#[contractevent]
pub struct Released {
    pub version: u32,
    pub code: BytesN<32>,
    pub security: bool,
    pub shops_moved: u32,
}

#[contractevent]
pub struct Paid {
    #[topic]
    pub name: String,
    pub amount: i128,
    pub paid_until: u64,
    pub version: u32,
}

#[contractevent]
pub struct Left {
    #[topic]
    pub name: String,
    pub version: u32,
}

#[contract]
pub struct ReleaseContract;

#[contractimpl]
impl ReleaseContract {
    /// `code` is release 1. It must already be uploaded.
    pub fn __constructor(env: Env, terms: Terms, code: BytesN<32>, note: String) {
        if terms.price <= 0 || terms.period == 0 {
            panic_with_error!(&env, Error::BadTerms);
        }
        env.storage().instance().set(&Key::Terms, &terms);
        save_shops(&env, &Vec::new(&env));
        add_release(&env, &mut Vec::new(&env), code, false, note);
        keep_alive(&env);
    }

    /// Publish a release. In this one transaction it reaches every shop whose subscription is
    /// paid, and, if it is a security fix, every other shop too. Returns how many tags moved.
    pub fn publish(env: Env, code: BytesN<32>, security: bool, note: String) -> u32 {
        terms_of(&env).author.require_auth();
        let version = add_release(&env, &mut releases_of(&env), code.clone(), security, note);

        let now = env.ledger().timestamp();
        let mut shops = shops_of(&env);
        let mut moved = 0;
        for index in 0..shops.len() {
            let mut shop = shops.get_unchecked(index);
            if shop.left || !(security || shop.paid_until > now) {
                continue;
            }
            env.executable_refs().set(&shop.name, &code);
            shop.version = version;
            if moved == 0 {
                // Keeps the new code from expiring. Every till on this release shares it.
                env.deployer()
                    .extend_ttl_for_code(shop.till.clone(), TTL_THRESHOLD, TTL_EXTEND_TO);
            }
            shops.set(index, shop);
            moved += 1;
        }
        save_shops(&env, &shops);
        keep_alive(&env);
        Released {
            version,
            code,
            security,
            shops_moved: moved,
        }
        .publish(&env);
        moved
    }

    /// Add a shop: take the first payment and deploy its till on a tag of its own.
    pub fn open_shop(env: Env, owner: Address, name: String, months: u32) -> Address {
        owner.require_auth();
        check_name(&env, &name);
        check_months(&env, months);
        let mut shops = shops_of(&env);
        if shops.len() >= MAX_SHOPS {
            panic_with_error!(&env, Error::FleetFull);
        }
        if position(&shops, &name).is_some() {
            panic_with_error!(&env, Error::NameTaken);
        }

        let terms = terms_of(&env);
        let amount = charge(&env, &terms, &owner, months);
        let releases = releases_of(&env);
        let version = releases.len();
        env.executable_refs()
            .set(&name, &releases.get_unchecked(version - 1).code);

        let salt: BytesN<32> = env.crypto().sha256(&name_bytes(&env, &name)).to_bytes();
        let till = env.deployer().with_current_contract(salt).deploy_contract(
            ContractExecutable::ExternalRef(ContractExecutableRef {
                owner: env.current_contract_address(),
                tag: name.clone(),
            }),
            (env.current_contract_address(), owner.clone(), name.clone()),
        );

        let paid_until = env.ledger().timestamp() + u64::from(months) * terms.period;
        shops.push_back(Shop {
            name: name.clone(),
            owner,
            till: till.clone(),
            paid_until,
            version,
            left: false,
        });
        save_shops(&env, &shops);
        keep_shop_alive(&env, &name, &till);
        keep_alive(&env);
        Paid {
            name,
            amount,
            paid_until,
            version,
        }
        .publish(&env);
        till
    }

    /// Pay for `months` more periods and move to the newest release, in one transaction.
    ///
    /// `version` is the release the owner was shown. If a newer one was published since, nothing
    /// happens: an owner never pays into code they have not seen listed.
    pub fn renew(env: Env, name: String, months: u32, version: u32) -> u64 {
        check_months(&env, months);
        let mut shops = shops_of(&env);
        let index = find(&env, &shops, &name);
        let mut shop = shops.get_unchecked(index);
        shop.owner.require_auth();
        if shop.left {
            panic_with_error!(&env, Error::ShopHasLeft);
        }
        let releases = releases_of(&env);
        if version != releases.len() {
            panic_with_error!(&env, Error::NewerRelease);
        }

        let terms = terms_of(&env);
        let amount = charge(&env, &terms, &shop.owner, months);
        env.executable_refs()
            .set(&name, &releases.get_unchecked(version - 1).code);

        // Time already paid for is kept; a lapsed shop starts again from now.
        let from = shop.paid_until.max(env.ledger().timestamp());
        shop.paid_until = from + u64::from(months) * terms.period;
        shop.version = version;
        let paid_until = shop.paid_until;
        keep_shop_alive(&env, &name, &shop.till);
        shops.set(index, shop);
        save_shops(&env, &shops);
        keep_alive(&env);
        Paid {
            name,
            amount,
            paid_until,
            version,
        }
        .publish(&env);
        paid_until
    }

    /// Called by a till whose owner is taking it off its tag. Only that till can call it.
    pub fn leave(env: Env, name: String) {
        let mut shops = shops_of(&env);
        let index = find(&env, &shops, &name);
        let mut shop = shops.get_unchecked(index);
        shop.till.require_auth();
        shop.left = true;
        let version = shop.version;
        shops.set(index, shop);
        save_shops(&env, &shops);
        Left { name, version }.publish(&env);
    }

    pub fn terms(env: Env) -> Terms {
        terms_of(&env)
    }

    /// Every release, oldest first. Release `n` is at position `n - 1`.
    pub fn releases(env: Env) -> Vec<Release> {
        releases_of(&env)
    }

    pub fn shops(env: Env) -> Vec<Shop> {
        shops_of(&env)
    }

    pub fn max_shops(_env: Env) -> u32 {
        MAX_SHOPS
    }
}

fn terms_of(env: &Env) -> Terms {
    // Present from the constructor on, like the two lists below.
    env.storage().instance().get(&Key::Terms).unwrap()
}

fn releases_of(env: &Env) -> Vec<Release> {
    env.storage().persistent().get(&Key::Releases).unwrap()
}

fn shops_of(env: &Env) -> Vec<Shop> {
    env.storage().persistent().get(&Key::Shops).unwrap()
}

fn save_shops(env: &Env, shops: &Vec<Shop>) {
    env.storage().persistent().set(&Key::Shops, shops);
    env.storage()
        .persistent()
        .extend_ttl(&Key::Shops, TTL_THRESHOLD, TTL_EXTEND_TO);
}

/// Record a release and point `@latest` at it. Setting that tag makes the network refuse a hash
/// that was never uploaded, even when no shop is there to receive it.
fn add_release(
    env: &Env,
    releases: &mut Vec<Release>,
    code: BytesN<32>,
    security: bool,
    note: String,
) -> u32 {
    if note.len() > MAX_NOTE {
        panic_with_error!(env, Error::NoteTooLong);
    }
    // Shop names cannot contain "@", so no shop can collide with this tag.
    let latest = String::from_str(env, "@latest");
    env.executable_refs().set(&latest, &code);
    env.executable_refs()
        .extend_ttl(&latest, TTL_THRESHOLD, TTL_EXTEND_TO);

    releases.push_back(Release {
        code,
        security,
        note,
        published_at: env.ledger().timestamp(),
    });
    env.storage().persistent().set(&Key::Releases, releases);
    env.storage()
        .persistent()
        .extend_ttl(&Key::Releases, TTL_THRESHOLD, TTL_EXTEND_TO);
    releases.len()
}

fn charge(env: &Env, terms: &Terms, owner: &Address, months: u32) -> i128 {
    let amount = terms.price * i128::from(months);
    TokenClient::new(env, &terms.token).transfer(owner, &terms.author, &amount);
    amount
}

fn check_months(env: &Env, months: u32) {
    if !(1..=MAX_MONTHS).contains(&months) {
        panic_with_error!(env, Error::BadMonths);
    }
}

/// 1 to 32 characters of `a`-`z`, `0`-`9` and `-`.
fn check_name(env: &Env, name: &String) {
    let ok = (1..=MAX_NAME).contains(&name.len())
        && name_bytes(env, name)
            .iter()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-');
    if !ok {
        panic_with_error!(env, Error::BadName);
    }
}

fn name_bytes(env: &Env, name: &String) -> Bytes {
    if name.len() > MAX_NAME {
        panic_with_error!(env, Error::BadName);
    }
    let mut buffer = [0u8; MAX_NAME as usize];
    let slice = &mut buffer[..name.len() as usize];
    name.copy_into_slice(slice);
    Bytes::from_slice(env, slice)
}

fn position(shops: &Vec<Shop>, name: &String) -> Option<u32> {
    (0..shops.len()).find(|&i| shops.get_unchecked(i).name == *name)
}

fn find(env: &Env, shops: &Vec<Shop>, name: &String) -> u32 {
    match position(shops, name) {
        Some(index) => index,
        None => panic_with_error!(env, Error::NoSuchShop),
    }
}

/// The till's instance, its code and its tag entry.
fn keep_shop_alive(env: &Env, name: &String, till: &Address) {
    env.executable_refs()
        .extend_ttl(name, TTL_THRESHOLD, TTL_EXTEND_TO);
    env.deployer()
        .extend_ttl(till.clone(), TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn keep_alive(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}
