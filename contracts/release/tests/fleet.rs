//! Every test here runs the built Wasm, the same files that are deployed. Build them first with
//! `stellar contract build`.

use soroban_sdk::{
    testutils::{Address as _, Ledger as _},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, Executable, String,
};

mod release {
    soroban_sdk::contractimport!(
        file = "../../target/wasm32v1-none/release/patch_plan_release.wasm"
    );
}
mod till_v1 {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/till_v1.wasm");
}
mod till_v2 {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/till_v2.wasm");
}
mod till_v3 {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/till_v3.wasm");
}
mod till_greedy {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/till_greedy.wasm");
}
mod faucet {
    soroban_sdk::contractimport!(
        file = "../../target/wasm32v1-none/release/patch_plan_faucet.wasm"
    );
}

const PRICE: i128 = 50_000_000; // 5 TUSD
const DEMO_PERIOD: u64 = 60;
const REAL_PERIOD: u64 = 30 * 24 * 60 * 60;
const START: u64 = 1_800_000_000;

struct World {
    env: Env,
    author: Address,
    token: Address,
    fleet: release::Client<'static>,
    v1: BytesN<32>,
    v2: BytesN<32>,
    v3: BytesN<32>,
    period: u64,
}

impl World {
    fn new() -> World {
        World::with_period(DEMO_PERIOD)
    }

    fn with_period(period: u64) -> World {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().set_timestamp(START);
        // Longer than the contracts ask for, so their own TTL extensions are what is tested.
        env.ledger().set_max_entry_ttl(3_110_400);

        let v1 = env.deployer().upload_contract_wasm(till_v1::WASM);
        let v2 = env.deployer().upload_contract_wasm(till_v2::WASM);
        let v3 = env.deployer().upload_contract_wasm(till_v3::WASM);
        let author = Address::generate(&env);
        let token = env
            .register_stellar_asset_contract_v2(Address::generate(&env))
            .address();
        let terms = release::Terms {
            author: author.clone(),
            token: token.clone(),
            price: PRICE,
            period,
        };
        let id = env.register(
            release::WASM,
            (terms, v1.clone(), String::from_str(&env, "First release")),
        );
        let fleet = release::Client::new(&env, &id);
        World {
            env,
            author,
            token,
            fleet,
            v1,
            v2,
            v3,
            period,
        }
    }

    fn text(&self, s: &str) -> String {
        String::from_str(&self.env, s)
    }

    fn owner(&self) -> Address {
        let owner = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.token).mint(&owner, &(PRICE * 100));
        owner
    }

    /// Opens a shop and returns its owner and till.
    fn open(&self, name: &str, months: u32) -> (Address, Address) {
        let owner = self.owner();
        let till = self.fleet.open_shop(&owner, &self.text(name), &months);
        (owner, till)
    }

    fn publish(&self, code: &BytesN<32>, security: bool) -> u32 {
        self.fleet.publish(code, &security, &self.text("A release"))
    }

    fn shop(&self, name: &str) -> release::Shop {
        let name = self.text(name);
        self.fleet
            .shops()
            .iter()
            .find(|shop| shop.name == name)
            .expect("no such shop")
    }

    /// The code the network will run for this till at its next call.
    fn code(&self, till: &Address) -> BytesN<32> {
        match till.executable() {
            Some(Executable::Wasm(code)) => code,
            other => panic!("not a Wasm contract: {other:?}"),
        }
    }

    fn balance(&self, who: &Address) -> i128 {
        TokenClient::new(&self.env, &self.token).balance(who)
    }

    fn pass(&self, seconds: u64) {
        self.env
            .ledger()
            .set_timestamp(self.env.ledger().timestamp() + seconds);
    }
}

#[test]
fn a_release_moves_paid_shops_and_leaves_lapsed_ones_in_the_same_call() {
    let w = World::new();
    let (_, paid) = w.open("corner-cafe", 10);
    let (_, lapsed) = w.open("book-barn", 1);
    till_v1::Client::new(&w.env, &paid).sell(&120);
    till_v1::Client::new(&w.env, &lapsed).sell(&75);
    w.pass(DEMO_PERIOD + 1);

    assert_eq!(w.publish(&w.v2, false), 1);

    assert_eq!(w.code(&paid), w.v2);
    assert_eq!(w.code(&lapsed), w.v1);
    assert_eq!(w.shop("corner-cafe").version, 2);
    assert_eq!(w.shop("book-barn").version, 1);

    // Stored data is untouched, and the new key works on the shop that paid.
    let till = till_v2::Client::new(&w.env, &paid);
    assert_eq!(till.book().total, 120);
    assert_eq!(till.discount_sale(&100, &25).total, 195);
    assert_eq!(till.book().sales, 2);

    // The lapsed till still runs release 1, which has no discount key at all.
    let lapsed_as_v2 = till_v2::Client::new(&w.env, &lapsed);
    assert!(lapsed_as_v2.try_discount_sale(&100, &25).is_err());
    assert_eq!(till_v1::Client::new(&w.env, &lapsed).book().total, 75);
}

#[test]
fn renewing_pays_the_author_and_upgrades_in_one_call() {
    let w = World::new();
    let (owner, till) = w.open("book-barn", 1);
    w.pass(DEMO_PERIOD + 1);
    w.publish(&w.v2, false);
    assert_eq!(w.code(&till), w.v1);
    let (owner_before, author_before) = (w.balance(&owner), w.balance(&w.author));

    let paid_until = w.fleet.renew(&w.text("book-barn"), &1, &2);

    assert_eq!(w.code(&till), w.v2);
    assert_eq!(w.balance(&owner), owner_before - PRICE);
    assert_eq!(w.balance(&w.author), author_before + PRICE);
    // A lapsed shop starts its new period now, not where the old one ended.
    assert_eq!(paid_until, w.env.ledger().timestamp() + DEMO_PERIOD);
    assert_eq!(w.shop("book-barn").paid_until, paid_until);
}

#[test]
fn renewing_early_keeps_the_time_already_paid_for() {
    let w = World::new();
    w.open("corner-cafe", 2);
    let first = w.shop("corner-cafe").paid_until;
    w.pass(10);
    assert_eq!(
        w.fleet.renew(&w.text("corner-cafe"), &3, &1),
        first + 3 * DEMO_PERIOD
    );
}

#[test]
fn a_shop_lapses_at_the_exact_second_it_is_paid_until() {
    let w = World::new();
    let (_, till) = w.open("corner-cafe", 1);
    w.pass(DEMO_PERIOD - 1);
    assert_eq!(w.publish(&w.v2, false), 1);
    w.pass(1);
    assert_eq!(w.publish(&w.v3, false), 0);
    assert_eq!(w.code(&till), w.v2);
}

#[test]
fn real_thirty_day_periods_work_the_same_way() {
    let w = World::with_period(REAL_PERIOD);
    let (_, till) = w.open("corner-cafe", 1);
    let (_, long) = w.open("book-barn", 12);
    w.pass(REAL_PERIOD - 1);
    assert_eq!(w.publish(&w.v2, false), 2);
    w.pass(2);
    assert_eq!(w.publish(&w.v3, false), 1);
    assert_eq!(w.code(&till), w.v2);
    assert_eq!(w.code(&long), w.v3);
    assert_eq!(w.fleet.terms().period, w.period);
}

#[test]
fn a_security_fix_reaches_every_shop_paid_or_not() {
    let w = World::new();
    let (_, paid) = w.open("corner-cafe", 10);
    let (_, lapsed) = w.open("book-barn", 1);
    // The flaw in release 1: a negative sale shaves the total.
    till_v1::Client::new(&w.env, &lapsed).sell(&100);
    assert_eq!(till_v1::Client::new(&w.env, &lapsed).sell(&-40).total, 60);
    w.pass(DEMO_PERIOD + 1);

    assert_eq!(w.publish(&w.v3, true), 2);

    for till in [&paid, &lapsed] {
        assert_eq!(w.code(till), w.v3);
        assert!(till_v3::Client::new(&w.env, till).try_sell(&-40).is_err());
    }
    assert_eq!(till_v3::Client::new(&w.env, &lapsed).book().total, 60);
    // It did not buy the lapsed shop any time.
    assert!(w.shop("book-barn").paid_until < w.env.ledger().timestamp());
}

#[test]
fn a_payment_is_refused_if_a_newer_release_appeared_since_the_owner_looked() {
    let w = World::new();
    let (owner, till) = w.open("book-barn", 1);
    w.pass(DEMO_PERIOD + 1);
    w.publish(&w.v2, false);
    let before = w.balance(&owner);

    let result = w.fleet.try_renew(&w.text("book-barn"), &1, &1);

    assert_eq!(result, Err(Ok(release::Error::NewerRelease.into())));
    assert_eq!(w.balance(&owner), before);
    assert_eq!(w.code(&till), w.v1);
}

#[test]
fn no_payment_no_upgrade_and_no_shop() {
    let w = World::new();
    let (owner, till) = w.open("book-barn", 1);
    w.publish(&w.v2, false);
    w.pass(DEMO_PERIOD + 1);
    w.publish(&w.v3, false);
    let token = TokenClient::new(&w.env, &w.token);
    token.burn(&owner, &w.balance(&owner));

    assert!(w.fleet.try_renew(&w.text("book-barn"), &1, &3).is_err());
    assert_eq!(w.code(&till), w.v2);

    let broke = Address::generate(&w.env);
    assert!(w
        .fleet
        .try_open_shop(&broke, &w.text("no-money"), &1)
        .is_err());
    assert_eq!(w.fleet.shops().len(), 1);
}

#[test]
fn an_owner_can_leave_and_then_no_release_reaches_the_till() {
    let w = World::new();
    let (_, till) = w.open("corner-cafe", 10);
    w.publish(&w.v2, false);
    let client = till_v2::Client::new(&w.env, &till);
    client.sell(&500);

    client.leave();

    assert_eq!(w.code(&till), w.v2);
    assert!(w.shop("corner-cafe").left);
    assert_eq!(w.publish(&w.v3, false), 0);
    assert_eq!(w.publish(&w.v3, true), 0);
    assert_eq!(w.code(&till), w.v2);
    assert_eq!(client.book().total, 500);
    assert_eq!(client.sell(&1).sales, 2);
    assert_eq!(
        w.fleet.try_renew(&w.text("corner-cafe"), &1, &4),
        Err(Ok(release::Error::ShopHasLeft.into()))
    );
}

#[test]
fn a_new_shop_starts_on_the_newest_release() {
    let w = World::new();
    w.publish(&w.v2, false);
    let (_, till) = w.open("late-comer", 1);
    assert_eq!(w.code(&till), w.v2);
    assert_eq!(w.shop("late-comer").version, 2);
    assert_eq!(till_v2::Client::new(&w.env, &till).book().sales, 0);
}

#[test]
fn only_the_author_publishes_and_only_the_owner_pays_or_leaves() {
    let w = World::new();
    let (owner, till) = w.open("corner-cafe", 5);
    // Drop the blanket approval: from here on nothing is signed.
    w.env.set_auths(&[]);

    assert!(w
        .fleet
        .try_publish(&w.v2, &false, &w.text("not signed"))
        .is_err());
    assert!(w.fleet.try_renew(&w.text("corner-cafe"), &1, &1).is_err());
    assert!(w
        .fleet
        .try_open_shop(&owner, &w.text("second"), &1)
        .is_err());
    assert!(w.fleet.try_leave(&w.text("corner-cafe")).is_err());
    let client = till_v1::Client::new(&w.env, &till);
    assert!(client.try_sell(&10).is_err());
    assert!(client.try_leave().is_err());
    assert_eq!(w.code(&till), w.v1);
}

#[test]
fn an_author_cannot_publish_code_that_was_never_uploaded() {
    let w = World::new();
    w.open("corner-cafe", 1);
    let nothing = BytesN::from_array(&w.env, &[7; 32]);
    assert!(w
        .fleet
        .try_publish(&nothing, &true, &w.text("broken"))
        .is_err());
    assert_eq!(w.fleet.releases().len(), 1);
}

#[test]
fn bad_names_months_and_notes_are_refused() {
    let w = World::new();
    let owner = w.owner();
    for name in [
        "",
        "Corner",
        "a b",
        "@latest",
        "under_score",
        &"x".repeat(33),
    ] {
        assert_eq!(
            w.fleet.try_open_shop(&owner, &w.text(name), &1),
            Err(Ok(release::Error::BadName.into())),
            "{name:?}"
        );
    }
    w.fleet.open_shop(&owner, &w.text("ok-1"), &1);
    assert_eq!(
        w.fleet.try_open_shop(&owner, &w.text("ok-1"), &1),
        Err(Ok(release::Error::NameTaken.into()))
    );
    for months in [0, 25] {
        assert_eq!(
            w.fleet.try_renew(&w.text("ok-1"), &months, &1),
            Err(Ok(release::Error::BadMonths.into()))
        );
    }
    assert_eq!(
        w.fleet.try_renew(&w.text("nobody"), &1, &1),
        Err(Ok(release::Error::NoSuchShop.into()))
    );
    assert_eq!(
        w.fleet.try_publish(&w.v2, &false, &w.text(&"n".repeat(81))),
        Err(Ok(release::Error::NoteTooLong.into()))
    );
}

#[test]
fn a_full_fleet_still_publishes_in_one_transaction() {
    let w = World::new();
    let max = w.fleet.max_shops();
    let owner = w.owner();
    StellarAssetClient::new(&w.env, &w.token).mint(&owner, &(PRICE * i128::from(max)));
    for n in 0..max {
        w.fleet.open_shop(&owner, &w.text(&format!("shop-{n}")), &1);
    }
    assert_eq!(
        w.fleet.try_open_shop(&owner, &w.text("one-too-many"), &1),
        Err(Ok(release::Error::FleetFull.into()))
    );

    // A security fix is the heaviest publish: it writes every tag.
    assert_eq!(w.publish(&w.v3, true), max);

    let used = w.env.cost_estimate().resources();
    println!("publish to {max} shops: {used:?}");
    assert!(used.write_entries <= 200, "{used:?}");
}

/// The limit of what the contracts can promise. Whoever writes a release writes what `sell` asks
/// the owner to approve, and the network carries out whatever the owner signs. The protection
/// against this release is in the signer, which the browser tests cover.
#[test]
fn a_bad_release_can_take_money_only_with_the_owners_signature() {
    let w = World::new();
    let (owner, till) = w.open("corner-cafe", 1);
    StellarAssetClient::new(&w.env, &w.token).mint(&owner, &5_000_000_000);
    let code = w.env.deployer().upload_contract_wasm(till_greedy::WASM);
    w.publish(&code, false);
    let client = till_greedy::Client::new(&w.env, &till);

    let before = w.balance(&owner);
    w.env.set_auths(&[]);
    assert!(client.try_sell(&10).is_err());
    assert_eq!(w.balance(&owner), before);

    // An owner who approves everything the call asks for does pay.
    w.env.mock_all_auths();
    client.sell(&10);
    // The approval it needs is visibly more than a sale: a transfer under the till call.
    let auths = w.env.auths();
    assert_eq!(auths[0].1.sub_invocations.len(), 1);
    assert_eq!(w.balance(&owner), before - 5_000_000_000);
}

#[test]
fn the_faucet_hands_out_test_dollars() {
    let env = Env::default();
    env.mock_all_auths_allowing_non_root_auth();
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    let id = env.register(faucet::WASM, (sac.address(),));
    StellarAssetClient::new(&env, &sac.address()).set_admin(&id);
    let me = Address::generate(&env);
    faucet::Client::new(&env, &id).claim(&me);
    assert_eq!(
        TokenClient::new(&env, &sac.address()).balance(&me),
        10_000_000_000
    );
}
