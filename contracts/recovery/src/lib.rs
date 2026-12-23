#![no_std]
//! Slow, cancellable recovery for customers' passkey accounts.
//!
//! This is a policy for an OpenZeppelin smart account. It is attached to the
//! account's one rule and decides who may act for the account:
//!
//! - Any of the account's own passkeys may do anything, as usual.
//! - With no passkey at all, exactly one thing is possible: adding the one
//!   replacement passkey that the guardian announced here at least `delay`
//!   seconds ago, and that nobody has cancelled since.
//!
//! So the guardian (BizMate's backend) can never move money, never act at once
//! and never act unseen. The owner stops a recovery with any passkey they still
//! have, without needing BizMate.

use soroban_sdk::{
    auth::{Context, ContractContext},
    contract, contracterror, contractevent, contractimpl, contracttype, panic_with_error, Address,
    Env, Symbol, TryFromVal, Val, Vec,
};
use stellar_accounts::smart_account::{ContextRule, ContextRuleType, Signer};

mod test;

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
const TTL_EXTEND: u32 = 90 * DAY_LEDGERS;
/// An announced recovery that nobody finishes goes stale.
const FINISH_WITHIN: u64 = 30 * 86_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    NotInstalled = 1,
    AlreadyInstalled = 2,
    NotAllowed = 3,
    NothingPending = 4,
    TooEarly = 5,
    TooLate = 6,
    WrongSigner = 7,
    UnsupportedRule = 8,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Pending {
    pub signer: Signer,
    pub ready_at: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Guardian,
    Delay,
    /// The rule this policy guards for an account.
    Rule(Address),
    Pending(Address),
}

#[contractevent]
pub struct RecoveryAnnounced {
    #[topic]
    pub account: Address,
    pub signer: Signer,
    pub ready_at: u64,
}

#[contractevent]
pub struct RecoveryCancelled {
    #[topic]
    pub account: Address,
}

#[contractevent]
pub struct RecoveryFinished {
    #[topic]
    pub account: Address,
    pub signer: Signer,
}

#[contract]
pub struct Recovery;

#[contractimpl]
impl Recovery {
    /// The delay is fixed for good, so a stolen backend key cannot shorten it.
    pub fn __constructor(env: Env, guardian: Address, delay: u64) {
        env.storage().instance().set(&Key::Guardian, &guardian);
        env.storage().instance().set(&Key::Delay, &delay);
    }

    /// Announces a replacement passkey. Announcing again starts the wait again.
    pub fn announce(env: Env, account: Address, signer: Signer) -> Result<u64, Error> {
        guardian(&env).require_auth();
        rule_of(&env, &account)?;
        // Only a key with its own verifier (a passkey), never another address.
        if !matches!(signer, Signer::External(..)) {
            return Err(Error::WrongSigner);
        }
        let ready_at = env.ledger().timestamp() + Self::delay(env.clone());
        let key = Key::Pending(account.clone());
        env.storage().persistent().set(&key, &Pending { signer: signer.clone(), ready_at });
        keep(&env, &key);
        RecoveryAnnounced { account, signer, ready_at }.publish(&env);
        Ok(ready_at)
    }

    /// Stops a recovery. The account itself (any passkey) or the guardian can.
    pub fn cancel(env: Env, account: Address, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        if caller != account && caller != guardian(&env) {
            return Err(Error::NotAllowed);
        }
        let key = Key::Pending(account.clone());
        if env.storage().persistent().has(&key) {
            env.storage().persistent().remove(&key);
            RecoveryCancelled { account }.publish(&env);
        }
        Ok(())
    }

    pub fn pending(env: Env, account: Address) -> Option<Pending> {
        env.storage().persistent().get(&Key::Pending(account))
    }

    pub fn delay(env: Env) -> u64 {
        env.storage().instance().get(&Key::Delay).unwrap()
    }

    pub fn guardian(env: Env) -> Address {
        guardian(&env)
    }

    // ---- policy interface, called by the smart account --------------------

    pub fn enforce(
        env: Env,
        context: Context,
        authenticated_signers: Vec<Signer>,
        context_rule: ContextRule,
        smart_account: Address,
    ) {
        smart_account.require_auth();
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
        match rule_of(&env, &smart_account) {
            Ok(id) if id == context_rule.id => {}
            _ => panic_with_error!(&env, Error::NotInstalled),
        }
        if !authenticated_signers.is_empty() {
            return;
        }
        if let Err(e) = finish(&env, &context, &context_rule, &smart_account) {
            panic_with_error!(&env, e);
        }
    }

    pub fn install(env: Env, _params: Val, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        // Any one signer is enough here, so the rule must be the owner's own.
        if context_rule.context_type != ContextRuleType::Default || context_rule.signers.is_empty() {
            panic_with_error!(&env, Error::UnsupportedRule);
        }
        let key = Key::Rule(smart_account);
        if env.storage().persistent().has(&key) {
            panic_with_error!(&env, Error::AlreadyInstalled);
        }
        env.storage().persistent().set(&key, &context_rule.id);
        keep(&env, &key);
        env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
    }

    pub fn uninstall(env: Env, context_rule: ContextRule, smart_account: Address) {
        smart_account.require_auth();
        match rule_of(&env, &smart_account) {
            Ok(id) if id == context_rule.id => {}
            _ => panic_with_error!(&env, Error::NotInstalled),
        }
        env.storage().persistent().remove(&Key::Rule(smart_account.clone()));
        env.storage().persistent().remove(&Key::Pending(smart_account));
    }
}

/// Allows `add_signer(rule, announced passkey)` on the account itself, once.
fn finish(env: &Env, context: &Context, rule: &ContextRule, account: &Address) -> Result<(), Error> {
    let Context::Contract(ContractContext { contract, fn_name, args }) = context else {
        return Err(Error::NotAllowed);
    };
    if contract != account || *fn_name != Symbol::new(env, "add_signer") || args.len() != 2 {
        return Err(Error::NotAllowed);
    }
    let key = Key::Pending(account.clone());
    let pending: Pending = env.storage().persistent().get(&key).ok_or(Error::NothingPending)?;
    let rule_id = u32::try_from_val(env, &args.get_unchecked(0)).map_err(|_| Error::NotAllowed)?;
    let signer = Signer::try_from_val(env, &args.get_unchecked(1)).map_err(|_| Error::WrongSigner)?;
    if rule_id != rule.id || signer != pending.signer {
        return Err(Error::WrongSigner);
    }
    let now = env.ledger().timestamp();
    if now < pending.ready_at {
        return Err(Error::TooEarly);
    }
    if now > pending.ready_at + FINISH_WITHIN {
        return Err(Error::TooLate);
    }
    env.storage().persistent().remove(&key);
    RecoveryFinished { account: account.clone(), signer }.publish(env);
    Ok(())
}

fn guardian(env: &Env) -> Address {
    env.storage().instance().get(&Key::Guardian).unwrap()
}

fn rule_of(env: &Env, account: &Address) -> Result<u32, Error> {
    let key = Key::Rule(account.clone());
    let id = env.storage().persistent().get(&key).ok_or(Error::NotInstalled)?;
    keep(env, &key);
    Ok(id)
}

fn keep(env: &Env, key: &Key) {
    env.storage().persistent().extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND);
}
