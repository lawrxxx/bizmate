#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    IntoVal,
};

const AMOUNT: i128 = 120_000_000;
const SPEND: i128 = 20_000_000;
const PER: i128 = 8_000_000;
const DAY: u64 = 86_400;

struct Ctx {
    env: Env,
    c: EscrowClient<'static>,
    token: TokenClient<'static>,
    admin: Address,
    operator: Address,
    treasury: Address,
    customer: Address,
    payee: Address,
}

fn id(env: &Env, n: u8) -> BytesN<32> {
    BytesN::from_array(env, &[n; 32])
}

fn setup() -> Ctx {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(1_000_000);
    let a = || Address::generate(&env);
    let (admin, operator, arbiter, treasury, customer, payee) = (a(), a(), a(), a(), a(), a());
    let sac = env.register_stellar_asset_contract_v2(Address::generate(&env));
    StellarAssetClient::new(&env, &sac.address()).mint(&customer, &(AMOUNT * 5));
    let addr = env.register(
        Escrow,
        (admin.clone(), operator.clone(), arbiter, treasury.clone(), sac.address()),
    );
    let c = EscrowClient::new(&env, &addr);
    c.set_payee(&payee, &true);
    let token = TokenClient::new(&env, &sac.address());
    Ctx { env, c, token, admin, operator, treasury, customer, payee }
}

impl Ctx {
    fn create(&self, n: u8) -> BytesN<32> {
        let j = id(&self.env, n);
        let deadline = self.env.ledger().timestamp() + 14 * DAY;
        self.c.create_job(&j, &self.customer, &AMOUNT, &SPEND, &PER, &deadline, &(7 * DAY));
        j
    }
    fn funded(&self, n: u8) -> BytesN<32> {
        let j = self.create(n);
        self.c.fund(&j, &AMOUNT);
        j
    }
    fn held(&self) -> i128 {
        self.token.balance(&self.c.address)
    }
    fn wait(&self, s: u64) {
        let t = self.env.ledger().timestamp();
        self.env.ledger().set_timestamp(t + s);
    }
}

#[test]
fn accepted_job_pays_payees_and_treasury_exactly() {
    let t = setup();
    let j = t.funded(1);
    assert_eq!(t.held(), AMOUNT);
    t.c.spend(&j, &id(&t.env, 9), &t.payee, &PER);
    t.c.deliver(&j);
    t.c.accept(&j);
    assert_eq!(t.token.balance(&t.payee), PER);
    assert_eq!(t.token.balance(&t.treasury), AMOUNT - PER);
    assert_eq!(t.held(), 0);
    assert_eq!(t.c.get_job(&j).status, Status::Settled);
}

#[test]
fn funding_needs_the_exact_amount_and_happens_once() {
    let t = setup();
    let j = t.create(1);
    assert_eq!(t.c.try_fund(&j, &(AMOUNT - 1)), Err(Ok(Error::InvalidAmount)));
    t.c.fund(&j, &AMOUNT);
    assert_eq!(t.c.try_fund(&j, &AMOUNT), Err(Ok(Error::WrongStatus)));
    assert_eq!(t.held(), AMOUNT);
}

#[test]
fn bad_terms_are_rejected() {
    let t = setup();
    let later = t.env.ledger().timestamp() + DAY;
    let mk = |amount: i128, spend: i128, per: i128, deadline: u64, review: u64| {
        t.c.try_create_job(&id(&t.env, 3), &t.customer, &amount, &spend, &per, &deadline, &review)
    };
    assert_eq!(mk(0, 0, 0, later, DAY), Err(Ok(Error::InvalidAmount)));
    assert_eq!(mk(10, 11, 1, later, DAY), Err(Ok(Error::InvalidLimits)));
    assert_eq!(mk(10, 5, 6, later, DAY), Err(Ok(Error::InvalidLimits)));
    assert_eq!(mk(10, -1, -1, later, DAY), Err(Ok(Error::InvalidLimits)));
    assert_eq!(mk(10, 5, 5, 5, DAY), Err(Ok(Error::InvalidDeadline)));
    assert_eq!(mk(10, 5, 5, later, 0), Err(Ok(Error::InvalidDeadline)));
    assert_eq!(mk(10, 5, 5, later, u64::MAX), Err(Ok(Error::InvalidDeadline)));
    t.create(1);
    let again = t.c.try_create_job(&id(&t.env, 1), &t.customer, &1, &0, &0, &later, &DAY);
    assert_eq!(again, Err(Ok(Error::JobExists)));
}

#[test]
fn spending_limits_hold() {
    let t = setup();
    let j = t.funded(1);
    let pay = |n: u8, to: &Address, amt: i128| t.c.try_spend(&j, &id(&t.env, n), to, &amt);
    assert_eq!(pay(1, &t.payee, PER + 1), Err(Ok(Error::OverPaymentLimit)));
    assert_eq!(pay(1, &t.payee, 0), Err(Ok(Error::InvalidAmount)));
    assert_eq!(pay(1, &t.payee, -5), Err(Ok(Error::InvalidAmount)));
    assert_eq!(pay(1, &t.operator, 1), Err(Ok(Error::PayeeNotAllowed)));
    assert!(pay(1, &t.payee, PER).is_ok());
    assert!(pay(2, &t.payee, PER).is_ok());
    assert_eq!(pay(3, &t.payee, PER), Err(Ok(Error::OverSpendLimit)));
    assert!(pay(3, &t.payee, SPEND - 2 * PER).is_ok());
    assert_eq!(pay(4, &t.payee, 1), Err(Ok(Error::OverSpendLimit)));
    assert_eq!(t.held(), AMOUNT - SPEND);
}

#[test]
fn a_payment_id_never_pays_twice_even_across_jobs_or_after_return() {
    let t = setup();
    let (a, b) = (t.funded(1), t.funded(2));
    let p = id(&t.env, 9);
    t.c.spend(&a, &p, &t.payee, &PER);
    assert_eq!(t.c.try_spend(&a, &p, &t.payee, &PER), Err(Ok(Error::PaymentExists)));
    assert_eq!(t.c.try_spend(&b, &p, &t.payee, &PER), Err(Ok(Error::PaymentExists)));
    t.c.return_payment(&p);
    assert_eq!(t.c.try_spend(&a, &p, &t.payee, &PER), Err(Ok(Error::PaymentExists)));
}

#[test]
fn returned_payment_restores_the_budget_once() {
    let t = setup();
    let j = t.funded(1);
    let p = id(&t.env, 9);
    t.c.spend(&j, &p, &t.payee, &PER);
    t.c.return_payment(&p);
    assert_eq!(t.c.get_job(&j).spent, 0);
    assert_eq!(t.held(), AMOUNT);
    assert_eq!(t.c.try_return_payment(&p), Err(Ok(Error::PaymentAlreadyReturned)));
}

#[test]
fn late_return_after_settlement_is_refused() {
    let t = setup();
    let j = t.funded(1);
    let p = id(&t.env, 9);
    t.c.spend(&j, &p, &t.payee, &PER);
    t.c.deliver(&j);
    t.c.accept(&j);
    assert_eq!(t.c.try_return_payment(&p), Err(Ok(Error::WrongStatus)));
}

#[test]
fn no_spending_before_funding_or_after_delivery() {
    let t = setup();
    let j = t.create(1);
    assert_eq!(t.c.try_spend(&j, &id(&t.env, 1), &t.payee, &1), Err(Ok(Error::WrongStatus)));
    t.c.fund(&j, &AMOUNT);
    t.c.deliver(&j);
    assert_eq!(t.c.try_spend(&j, &id(&t.env, 1), &t.payee, &1), Err(Ok(Error::WrongStatus)));
}

#[test]
fn acceptance_only_after_delivery_and_only_once() {
    let t = setup();
    let j = t.funded(1);
    assert_eq!(t.c.try_accept(&j), Err(Ok(Error::WrongStatus)));
    t.c.deliver(&j);
    t.c.accept(&j);
    assert_eq!(t.c.try_accept(&j), Err(Ok(Error::WrongStatus)));
    assert_eq!(t.c.try_refund(&j), Err(Ok(Error::WrongStatus)));
    assert_eq!(t.c.try_dispute(&j, &t.customer), Err(Ok(Error::WrongStatus)));
}

#[test]
fn dispute_split_is_exact() {
    let t = setup();
    let j = t.funded(1);
    let before = t.token.balance(&t.customer);
    t.c.spend(&j, &id(&t.env, 9), &t.payee, &PER);
    t.c.deliver(&j);
    t.c.dispute(&j, &t.customer);
    assert_eq!(t.c.try_accept(&j), Err(Ok(Error::WrongStatus)));
    let left = AMOUNT - PER;
    assert_eq!(t.c.try_resolve(&j, &(left + 1)), Err(Ok(Error::InvalidAmount)));
    assert_eq!(t.c.try_resolve(&j, &-1), Err(Ok(Error::InvalidAmount)));
    t.c.resolve(&j, &40_000_000);
    assert_eq!(t.token.balance(&t.customer), before + 40_000_000);
    assert_eq!(t.token.balance(&t.treasury), left - 40_000_000);
    assert_eq!(t.held(), 0);
    assert_eq!(t.c.try_resolve(&j, &0), Err(Ok(Error::WrongStatus)));
}

#[test]
fn operator_can_only_escalate_after_the_review_period() {
    let t = setup();
    let j = t.funded(1);
    assert_eq!(t.c.try_dispute(&j, &t.operator), Err(Ok(Error::TooEarly)));
    t.c.deliver(&j);
    assert_eq!(t.c.try_dispute(&j, &t.operator), Err(Ok(Error::TooEarly)));
    assert_eq!(t.c.try_dispute(&j, &t.payee), Err(Ok(Error::NotAllowed)));
    t.wait(7 * DAY);
    t.c.dispute(&j, &t.operator);
    assert_eq!(t.c.get_job(&j).status, Status::Disputed);
    assert_eq!(t.held(), AMOUNT);
}

#[test]
fn customer_can_reclaim_after_a_missed_deadline_even_when_paused() {
    let t = setup();
    let j = t.funded(1);
    let before = t.token.balance(&t.customer);
    assert_eq!(t.c.try_reclaim(&j), Err(Ok(Error::TooEarly)));
    t.wait(14 * DAY);
    t.c.set_paused(&true);
    t.c.reclaim(&j);
    assert_eq!(t.token.balance(&t.customer), before + AMOUNT);
    assert_eq!(t.c.get_job(&j).status, Status::Refunded);
}

#[test]
fn refund_leaves_other_jobs_untouched() {
    let t = setup();
    let (a, b) = (t.funded(1), t.funded(2));
    t.c.spend(&a, &id(&t.env, 9), &t.payee, &PER);
    t.c.refund(&a);
    assert_eq!(t.held(), AMOUNT);
    t.c.deliver(&b);
    t.c.accept(&b);
    assert_eq!(t.token.balance(&t.treasury), AMOUNT);
}

#[test]
fn pause_blocks_new_money_and_spending() {
    let t = setup();
    let (a, b) = (t.funded(1), t.create(2));
    t.c.set_paused(&true);
    assert_eq!(t.c.try_fund(&b, &AMOUNT), Err(Ok(Error::Paused)));
    assert_eq!(t.c.try_spend(&a, &id(&t.env, 9), &t.payee, &1), Err(Ok(Error::Paused)));
    t.c.refund(&a);
    assert_eq!(t.held(), 0);
}

/// Every privileged call must fail when the wrong account signs it.
#[test]
fn wrong_signer_is_rejected() {
    let t = setup();
    let j = t.funded(1);
    let p = id(&t.env, 9);
    let stranger = Address::generate(&t.env);
    macro_rules! denied {
        ($f:literal, $args:expr, $call:expr) => {
            t.env.mock_auths(&[MockAuth {
                address: &stranger,
                invoke: &MockAuthInvoke {
                    contract: &t.c.address,
                    fn_name: $f,
                    args: $args.into_val(&t.env),
                    sub_invokes: &[],
                },
            }]);
            assert!($call.is_err(), "{} accepted a stranger", $f);
        };
    }
    denied!("spend", (&j, &p, &t.payee, 1i128), t.c.try_spend(&j, &p, &t.payee, &1));
    denied!("deliver", (&j,), t.c.try_deliver(&j));
    denied!("refund", (&j,), t.c.try_refund(&j));
    denied!("dispute", (&j, &t.customer), t.c.try_dispute(&j, &t.customer));
    denied!("set_payee", (&stranger, true), t.c.try_set_payee(&stranger, &true));
    denied!("set_paused", (true,), t.c.try_set_paused(&true));
    denied!("set_role", (Role::Operator, &stranger), t.c.try_set_role(&Role::Operator, &stranger));
    // Even the operator cannot accept on the customer's behalf, settle a dispute
    // or add a payee.
    t.env.mock_all_auths();
    t.c.deliver(&j);
    denied!("accept", (&j,), t.c.try_accept(&j));
    t.env.mock_auths(&[MockAuth {
        address: &t.operator,
        invoke: &MockAuthInvoke {
            contract: &t.c.address,
            fn_name: "accept",
            args: (&j,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.c.try_accept(&j).is_err());
    t.env.mock_all_auths();
    t.c.dispute(&j, &t.customer);
    denied!("resolve", (&j, 0i128), t.c.try_resolve(&j, &0));
    assert_eq!(t.held(), AMOUNT);
    assert_eq!(t.c.get_role(&Role::Admin), t.admin);
}
