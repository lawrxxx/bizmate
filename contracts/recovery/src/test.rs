#![cfg(test)]
//! Runs against a real smart account (OpenZeppelin's own auth code), so these
//! check what the account accepts, not just what the policy says.
extern crate std;

use crate::{Error, Recovery, RecoveryClient};
use soroban_sdk::{
    auth::{Context, ContractContext, CustomAccountInterface},
    contract, contractimpl,
    crypto::Hash,
    map,
    testutils::{Address as _, Ledger, BytesN as _},
    vec, Address, Bytes, BytesN, Env, IntoVal, Map, String, Symbol, Val, Vec,
};
use stellar_accounts::smart_account::{
    self, AuthDigestPreimage, AuthPayload, ContextRule, ContextRuleType, Signer, SmartAccount, SmartAccountError,
};

/// Stands in for the passkey check: the "signature" must equal the key.
#[contract]
struct Verifier;
#[contractimpl]
impl Verifier {
    pub fn verify(_e: Env, _payload: Bytes, key: Bytes, sig: Bytes) -> bool {
        key == sig
    }
    pub fn batch_canonicalize_key(_e: Env, keys: Vec<Bytes>) -> Vec<Bytes> {
        keys
    }
}

#[contract]
struct Account;
#[contractimpl]
impl Account {
    pub fn __constructor(e: &Env, signers: Vec<Signer>, policies: Map<Address, Val>) {
        smart_account::add_context_rule(
            e, &ContextRuleType::Default, &String::from_str(e, "owner"), None, &signers, &policies,
        );
    }
}
#[contractimpl]
impl CustomAccountInterface for Account {
    type Error = SmartAccountError;
    type Signature = AuthPayload;
    fn __check_auth(e: Env, p: Hash<32>, s: AuthPayload, c: Vec<Context>) -> Result<(), Self::Error> {
        smart_account::do_check_auth(&e, &p, &s, &c)
    }
}
#[contractimpl(contracttrait)]
impl SmartAccount for Account {}

const DELAY: u64 = 172_800;

struct T {
    e: Env,
    verifier: Address,
    policy: Address,
    account: Address,
    guardian: Address,
    owner: Signer,
}

impl T {
    fn new() -> Self {
        let e = Env::default();
        e.ledger().set_timestamp(1_000_000);
        e.mock_all_auths();
        let verifier = e.register(Verifier, ());
        let guardian = Address::generate(&e);
        let policy = e.register(Recovery, (guardian.clone(), DELAY));
        let owner = Signer::External(verifier.clone(), Bytes::from_array(&e, &[1; 65]));
        let policies: Map<Address, Val> = map![&e, (policy.clone(), ().into_val(&e))];
        let account = e.register(Account, (vec![&e, owner.clone()], policies));
        T { e, verifier, policy, account, guardian, owner }
    }
    fn client(&self) -> RecoveryClient<'_> {
        RecoveryClient::new(&self.e, &self.policy)
    }
    fn key(&self, n: u8) -> Signer {
        Signer::External(self.verifier.clone(), Bytes::from_array(&self.e, &[n; 65]))
    }
    fn call(&self, contract: &Address, name: &str, args: Vec<Val>) -> Context {
        Context::Contract(ContractContext {
            contract: contract.clone(), fn_name: Symbol::new(&self.e, name), args,
        })
    }
    fn add(&self, rule: u32, s: &Signer) -> Context {
        self.call(&self.account, "add_signer", vec![&self.e, rule.into_val(&self.e), s.into_val(&self.e)])
    }
    /// What the network does when something asks for the account's approval.
    fn allows(&self, signed_by: &[&Signer], contexts: &[Context]) -> bool {
        let mut signers = Map::new(&self.e);
        for s in signed_by {
            let Signer::External(_, key) = s else { panic!() };
            signers.set((*s).clone(), key.clone());
        }
        let mut c = Vec::new(&self.e);
        let mut ids = Vec::new(&self.e);
        for x in contexts {
            c.push_back(x.clone());
            ids.push_back(0u32);
        }
        self.e
            .try_invoke_contract_check_auth::<SmartAccountError>(
                &self.account, &BytesN::random(&self.e),
                AuthPayload { signers, context_rule_ids: ids }.into_val(&self.e), &c,
            )
            .is_ok()
    }
    fn later(&self, seconds: u64) {
        self.e.ledger().set_timestamp(self.e.ledger().timestamp() + seconds);
    }
    fn transfer(&self) -> Context {
        self.call(&Address::generate(&self.e), "transfer", vec![&self.e])
    }
}

#[test]
fn a_passkey_can_act_and_nobody_else_can() {
    let t = T::new();
    assert!(t.allows(&[&t.owner], &[t.transfer()]));
    assert!(!t.allows(&[], &[t.transfer()]));
    assert!(!t.allows(&[&t.key(9)], &[t.transfer()]));
    assert!(!t.allows(&[], &[t.add(0, &t.key(9))]));
}

#[test]
fn recovery_works_only_after_the_wait_and_only_once() {
    let t = T::new();
    let new = t.key(2);
    assert_eq!(t.client().announce(&t.account, &new), 1_000_000 + DELAY);
    assert!(!t.allows(&[], &[t.add(0, &new)]));
    t.later(DELAY - 1);
    assert!(!t.allows(&[], &[t.add(0, &new)]));
    t.later(1);
    assert!(t.allows(&[], &[t.add(0, &new)]));
    assert_eq!(t.client().pending(&t.account), None);
    assert!(!t.allows(&[], &[t.add(0, &new)]));
}

#[test]
fn a_ready_recovery_allows_nothing_but_the_announced_passkey() {
    let t = T::new();
    let new = t.key(2);
    t.client().announce(&t.account, &new);
    t.later(DELAY);
    let e = &t.e;
    assert!(!t.allows(&[], &[t.transfer()]));
    assert!(!t.allows(&[], &[t.add(0, &t.key(3))]));
    assert!(!t.allows(&[], &[t.add(1, &new)]));
    assert!(!t.allows(&[], &[t.call(&t.account, "remove_signer", vec![e, 0u32.into_val(e), 0u32.into_val(e)])]));
    assert!(!t.allows(&[], &[t.call(&t.account, "execute", vec![e, 0u32.into_val(e), new.into_val(e)])]));
    assert!(!t.allows(&[], &[t.call(&Address::generate(e), "add_signer", vec![e, 0u32.into_val(e), new.into_val(e)])]));
    // Nothing can ride along with it either.
    assert!(!t.allows(&[], &[t.add(0, &new), t.transfer()]));
    assert!(!t.allows(&[], &[t.add(0, &new), t.add(0, &new)]));
    // The new passkey is no use until it has really been added.
    assert!(!t.allows(&[&new], &[t.transfer()]));
}

#[test]
fn the_owner_or_the_guardian_can_cancel_and_strangers_cannot() {
    let t = T::new();
    let new = t.key(2);
    for who in [&t.account, &t.guardian] {
        t.client().announce(&t.account, &new);
        t.client().cancel(&t.account, who);
        t.later(DELAY);
        assert!(!t.allows(&[], &[t.add(0, &new)]));
    }
    t.client().announce(&t.account, &new);
    let r = t.client().try_cancel(&t.account, &Address::generate(&t.e));
    assert_eq!(r, Err(Ok(Error::NotAllowed)));
    t.client().cancel(&t.account, &t.account);
    t.client().cancel(&t.account, &t.account); // again is harmless
}

#[test]
fn announcing_again_restarts_the_wait_and_old_ones_go_stale() {
    let t = T::new();
    t.client().announce(&t.account, &t.key(2));
    t.later(DELAY - 10);
    t.client().announce(&t.account, &t.key(3));
    t.later(10);
    assert!(!t.allows(&[], &[t.add(0, &t.key(2))]));
    assert!(!t.allows(&[], &[t.add(0, &t.key(3))]));
    t.later(DELAY + 31 * 86_400);
    assert!(!t.allows(&[], &[t.add(0, &t.key(3))]));
}

#[test]
fn only_the_guardian_can_announce_and_only_a_passkey() {
    let t = T::new();
    let r = t.client().try_announce(&t.account, &Signer::Delegated(Address::generate(&t.e)));
    assert_eq!(r, Err(Ok(Error::WrongSigner)));
    let r = t.client().try_announce(&Address::generate(&t.e), &t.key(2));
    assert_eq!(r, Err(Ok(Error::NotInstalled)));
    t.client().announce(&t.account, &t.key(2));
    assert_eq!(t.e.auths()[0].0, t.guardian);
    t.e.set_auths(&[]);
    assert!(t.client().try_announce(&t.account, &t.key(3)).is_err());
}

#[test]
fn accounts_do_not_affect_each_other() {
    let t = T::new();
    let policies: Map<Address, Val> = map![&t.e, (t.policy.clone(), ().into_val(&t.e))];
    let other = t.e.register(Account, (vec![&t.e, t.key(7)], policies));
    t.client().announce(&other, &t.key(2));
    t.later(DELAY);
    assert!(!t.allows(&[], &[t.add(0, &t.key(2))]));
}
