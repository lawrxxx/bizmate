#![no_std]
//! BizMate job escrow.
//!
//! One contract instance holds the money for many jobs. Each job is isolated:
//! a job can only ever pay out what was paid in for it.
//!
//! Roles
//! - admin:    cold key. Rotates roles, manages the payee allow-list, pauses.
//! - operator: BizMate's backend signer. Registers jobs, makes capped payments
//!             to allow-listed payees, marks work delivered, refunds customers.
//!             It can never move money to an address of its own choosing.
//! - arbiter:  settles disputes, by splitting what is left between the two sides.
//! - treasury: the only place BizMate's earnings can go.
//! - customer: funds the job, accepts it, disputes it, reclaims after a missed
//!             deadline.
//!
//! No customer or business information is stored here. Job and payment ids are
//! opaque 32-byte values.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, Address, BytesN, Env,
};

mod test;

const DAY_LEDGERS: u32 = 17_280;
const TTL_THRESHOLD: u32 = 30 * DAY_LEDGERS;
const TTL_EXTEND: u32 = 90 * DAY_LEDGERS;
const MAX_REVIEW_SECONDS: u64 = 60 * 86_400;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    JobExists = 1,
    JobNotFound = 2,
    InvalidAmount = 3,
    InvalidLimits = 4,
    InvalidDeadline = 5,
    WrongStatus = 6,
    PaymentExists = 7,
    PaymentNotFound = 8,
    PaymentAlreadyReturned = 9,
    PayeeNotAllowed = 10,
    OverPaymentLimit = 11,
    OverSpendLimit = 12,
    NotAllowed = 13,
    TooEarly = 14,
    Paused = 15,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Status {
    AwaitingFunds = 0,
    Funded = 1,
    Delivered = 2,
    Disputed = 3,
    Settled = 4,
    Refunded = 5,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Job {
    pub customer: Address,
    /// What the customer pays in.
    pub amount: i128,
    /// The most that may be spent on outside services for this job.
    pub spend_limit: i128,
    /// The most any single outside payment may be.
    pub payment_limit: i128,
    /// Spent so far, net of returned payments.
    pub spent: i128,
    pub status: Status,
    /// After this time the customer can take the money back if nothing was delivered.
    pub deadline: u64,
    pub review_seconds: u64,
    pub review_ends: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Payment {
    pub job_id: BytesN<32>,
    pub to: Address,
    pub amount: i128,
    pub returned: bool,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Admin,
    Operator,
    Arbiter,
    Treasury,
    Token,
    Paused,
    Payee(Address),
    Job(BytesN<32>),
    Payment(BytesN<32>),
}

#[contractevent]
pub struct JobStatus {
    #[topic]
    pub job_id: BytesN<32>,
    pub status: Status,
}

#[contractevent]
pub struct PaymentMade {
    #[topic]
    pub job_id: BytesN<32>,
    #[topic]
    pub payment_id: BytesN<32>,
    pub to: Address,
    pub amount: i128,
}

#[contractevent]
pub struct PaymentReturned {
    #[topic]
    pub job_id: BytesN<32>,
    #[topic]
    pub payment_id: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
pub struct PaidOut {
    #[topic]
    pub job_id: BytesN<32>,
    pub to_customer: i128,
    pub to_treasury: i128,
}

#[contractevent]
pub struct RoleChanged {
    #[topic]
    pub role: Role,
    pub address: Address,
}

#[contractevent]
pub struct PayeeChanged {
    #[topic]
    pub payee: Address,
    pub allowed: bool,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Role {
    Admin = 0,
    Operator = 1,
    Arbiter = 2,
    Treasury = 3,
}

#[contract]
pub struct Escrow;

#[contractimpl]
impl Escrow {
    pub fn __constructor(
        env: Env,
        admin: Address,
        operator: Address,
        arbiter: Address,
        treasury: Address,
        token: Address,
    ) {
        let s = env.storage().instance();
        s.set(&Key::Admin, &admin);
        s.set(&Key::Operator, &operator);
        s.set(&Key::Arbiter, &arbiter);
        s.set(&Key::Treasury, &treasury);
        s.set(&Key::Token, &token);
        s.set(&Key::Paused, &false);
    }

    // ---- job lifecycle -------------------------------------------------

    /// Registers the agreed terms. No money moves until the customer funds it.
    pub fn create_job(
        env: Env,
        job_id: BytesN<32>,
        customer: Address,
        amount: i128,
        spend_limit: i128,
        payment_limit: i128,
        deadline: u64,
        review_seconds: u64,
    ) -> Result<(), Error> {
        auth(&env, Key::Operator);
        not_paused(&env)?;
        if env.storage().persistent().has(&Key::Job(job_id.clone())) {
            return Err(Error::JobExists);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if spend_limit < 0 || spend_limit > amount || payment_limit < 0 || payment_limit > spend_limit
        {
            return Err(Error::InvalidLimits);
        }
        if deadline <= env.ledger().timestamp()
            || review_seconds == 0
            || review_seconds > MAX_REVIEW_SECONDS
        {
            return Err(Error::InvalidDeadline);
        }
        let job = Job {
            customer,
            amount,
            spend_limit,
            payment_limit,
            spent: 0,
            status: Status::AwaitingFunds,
            deadline,
            review_seconds,
            review_ends: 0,
        };
        save(&env, &job_id, &job);
        Ok(())
    }

    /// The customer pays the agreed amount in. `amount` is repeated so that the
    /// customer's signature covers the exact figure they agreed to.
    pub fn fund(env: Env, job_id: BytesN<32>, amount: i128) -> Result<(), Error> {
        not_paused(&env)?;
        let mut job = load(&env, &job_id)?;
        job.customer.require_auth();
        expect(&job, Status::AwaitingFunds)?;
        if amount != job.amount {
            return Err(Error::InvalidAmount);
        }
        if env.ledger().timestamp() >= job.deadline {
            return Err(Error::InvalidDeadline);
        }
        job.status = Status::Funded;
        save(&env, &job_id, &job);
        usdc(&env).transfer(&job.customer, &env.current_contract_address(), &amount);
        Ok(())
    }

    /// Pays an allow-listed payee from a job's budget. `payment_id` can be used
    /// once, ever, so a retried request cannot pay twice.
    pub fn spend(
        env: Env,
        job_id: BytesN<32>,
        payment_id: BytesN<32>,
        to: Address,
        amount: i128,
    ) -> Result<(), Error> {
        auth(&env, Key::Operator);
        not_paused(&env)?;
        let mut job = load(&env, &job_id)?;
        expect(&job, Status::Funded)?;
        let pkey = Key::Payment(payment_id.clone());
        if env.storage().persistent().has(&pkey) {
            return Err(Error::PaymentExists);
        }
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if !Self::is_payee(env.clone(), to.clone()) {
            return Err(Error::PayeeNotAllowed);
        }
        if amount > job.payment_limit {
            return Err(Error::OverPaymentLimit);
        }
        if amount > job.spend_limit - job.spent {
            return Err(Error::OverSpendLimit);
        }
        job.spent += amount;
        save(&env, &job_id, &job);
        let payment = Payment { job_id: job_id.clone(), to: to.clone(), amount, returned: false };
        save_payment(&env, &payment_id, &payment);
        usdc(&env).transfer(&env.current_contract_address(), &to, &amount);
        PaymentMade { job_id, payment_id, to, amount }.publish(&env);
        Ok(())
    }

    /// A payee gives a payment back in full, for example when the outside
    /// service failed. Only possible while the job still holds money.
    pub fn return_payment(env: Env, payment_id: BytesN<32>) -> Result<(), Error> {
        let mut payment = Self::get_payment(env.clone(), payment_id.clone())?;
        payment.to.require_auth();
        if payment.returned {
            return Err(Error::PaymentAlreadyReturned);
        }
        let mut job = load(&env, &payment.job_id)?;
        if !matches!(job.status, Status::Funded | Status::Delivered | Status::Disputed) {
            return Err(Error::WrongStatus);
        }
        payment.returned = true;
        job.spent -= payment.amount;
        save_payment(&env, &payment_id, &payment);
        save(&env, &payment.job_id, &job);
        usdc(&env).transfer(&payment.to, &env.current_contract_address(), &payment.amount);
        PaymentReturned { job_id: payment.job_id, payment_id, amount: payment.amount }.publish(&env);
        Ok(())
    }

    /// Starts the customer's review. No further spending is possible.
    pub fn deliver(env: Env, job_id: BytesN<32>) -> Result<(), Error> {
        auth(&env, Key::Operator);
        not_paused(&env)?;
        let mut job = load(&env, &job_id)?;
        expect(&job, Status::Funded)?;
        job.status = Status::Delivered;
        job.review_ends = env.ledger().timestamp() + job.review_seconds;
        save(&env, &job_id, &job);
        Ok(())
    }

    /// The customer accepts the work and what is left goes to the treasury.
    pub fn accept(env: Env, job_id: BytesN<32>) -> Result<(), Error> {
        let mut job = load(&env, &job_id)?;
        job.customer.require_auth();
        expect(&job, Status::Delivered)?;
        job.status = Status::Settled;
        pay_out(&env, &job_id, &job, 0);
        Ok(())
    }

    /// Freezes the job until the arbiter decides. The customer can do this any
    /// time after funding. The operator can only do it once the review period
    /// has passed without an answer, so silence never pays BizMate by itself.
    pub fn dispute(env: Env, job_id: BytesN<32>, caller: Address) -> Result<(), Error> {
        caller.require_auth();
        let mut job = load(&env, &job_id)?;
        if !matches!(job.status, Status::Funded | Status::Delivered) {
            return Err(Error::WrongStatus);
        }
        if caller != job.customer {
            if caller != role(&env, Key::Operator) {
                return Err(Error::NotAllowed);
            }
            if job.status != Status::Delivered || env.ledger().timestamp() < job.review_ends {
                return Err(Error::TooEarly);
            }
        }
        job.status = Status::Disputed;
        save(&env, &job_id, &job);
        Ok(())
    }

    /// The arbiter splits what is left between customer and treasury.
    pub fn resolve(env: Env, job_id: BytesN<32>, to_customer: i128) -> Result<(), Error> {
        auth(&env, Key::Arbiter);
        let mut job = load(&env, &job_id)?;
        expect(&job, Status::Disputed)?;
        let left = job.amount - job.spent;
        if to_customer < 0 || to_customer > left {
            return Err(Error::InvalidAmount);
        }
        job.status = if to_customer == left { Status::Refunded } else { Status::Settled };
        pay_out(&env, &job_id, &job, to_customer);
        Ok(())
    }

    /// BizMate gives back everything that is left. Money can only go to the customer.
    pub fn refund(env: Env, job_id: BytesN<32>) -> Result<(), Error> {
        auth(&env, Key::Operator);
        let mut job = load(&env, &job_id)?;
        if !matches!(job.status, Status::Funded | Status::Delivered | Status::Disputed) {
            return Err(Error::WrongStatus);
        }
        job.status = Status::Refunded;
        let left = job.amount - job.spent;
        pay_out(&env, &job_id, &job, left);
        Ok(())
    }

    /// The customer takes back what is left when the deadline passed with
    /// nothing delivered. Works without BizMate, and while paused.
    pub fn reclaim(env: Env, job_id: BytesN<32>) -> Result<(), Error> {
        let mut job = load(&env, &job_id)?;
        job.customer.require_auth();
        expect(&job, Status::Funded)?;
        if env.ledger().timestamp() < job.deadline {
            return Err(Error::TooEarly);
        }
        job.status = Status::Refunded;
        let left = job.amount - job.spent;
        pay_out(&env, &job_id, &job, left);
        Ok(())
    }

    // ---- administration ------------------------------------------------

    pub fn set_role(env: Env, which: Role, address: Address) {
        auth(&env, Key::Admin);
        let key = match which {
            Role::Admin => {
                // The new admin must sign too, so the role cannot be lost to a typo.
                address.require_auth();
                Key::Admin
            }
            Role::Operator => Key::Operator,
            Role::Arbiter => Key::Arbiter,
            Role::Treasury => Key::Treasury,
        };
        env.storage().instance().set(&key, &address);
        RoleChanged { role: which, address }.publish(&env);
    }

    pub fn set_payee(env: Env, payee: Address, allowed: bool) {
        auth(&env, Key::Admin);
        let key = Key::Payee(payee.clone());
        if allowed {
            env.storage().persistent().set(&key, &true);
            env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
        } else {
            env.storage().persistent().remove(&key);
        }
        PayeeChanged { payee, allowed }.publish(&env);
    }

    /// Stops new jobs, funding, spending and delivery. Customers can still
    /// accept, dispute and reclaim, and refunds still work.
    pub fn set_paused(env: Env, paused: bool) {
        auth(&env, Key::Admin);
        env.storage().instance().set(&Key::Paused, &paused);
    }

    // ---- reads ---------------------------------------------------------

    pub fn get_job(env: Env, job_id: BytesN<32>) -> Result<Job, Error> {
        env.storage().persistent().get(&Key::Job(job_id)).ok_or(Error::JobNotFound)
    }

    pub fn get_payment(env: Env, payment_id: BytesN<32>) -> Result<Payment, Error> {
        env.storage().persistent().get(&Key::Payment(payment_id)).ok_or(Error::PaymentNotFound)
    }

    pub fn is_payee(env: Env, payee: Address) -> bool {
        env.storage().persistent().get(&Key::Payee(payee)).unwrap_or(false)
    }

    pub fn is_paused(env: Env) -> bool {
        env.storage().instance().get(&Key::Paused).unwrap_or(false)
    }

    pub fn get_role(env: Env, which: Role) -> Address {
        role(
            &env,
            match which {
                Role::Admin => Key::Admin,
                Role::Operator => Key::Operator,
                Role::Arbiter => Key::Arbiter,
                Role::Treasury => Key::Treasury,
            },
        )
    }

    pub fn get_token(env: Env) -> Address {
        role(&env, Key::Token)
    }
}

fn role(env: &Env, key: Key) -> Address {
    // Always present: every role is set in the constructor.
    env.storage().instance().get(&key).unwrap()
}

fn auth(env: &Env, key: Key) {
    role(env, key).require_auth();
    env.storage().instance().extend_ttl(TTL_THRESHOLD, TTL_EXTEND);
}

fn not_paused(env: &Env) -> Result<(), Error> {
    if Escrow::is_paused(env.clone()) {
        return Err(Error::Paused);
    }
    Ok(())
}

fn expect(job: &Job, status: Status) -> Result<(), Error> {
    if job.status == status {
        Ok(())
    } else {
        Err(Error::WrongStatus)
    }
}

fn load(env: &Env, job_id: &BytesN<32>) -> Result<Job, Error> {
    Escrow::get_job(env.clone(), job_id.clone())
}

fn save(env: &Env, job_id: &BytesN<32>, job: &Job) {
    let key = Key::Job(job_id.clone());
    let p = env.storage().persistent();
    let previous: Option<Job> = p.get(&key);
    p.set(&key, job);
    p.extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
    if previous.map(|j| j.status) != Some(job.status) {
        JobStatus { job_id: job_id.clone(), status: job.status }.publish(env);
    }
}

fn save_payment(env: &Env, payment_id: &BytesN<32>, payment: &Payment) {
    let key = Key::Payment(payment_id.clone());
    env.storage().persistent().set(&key, payment);
    env.storage().persistent().extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND);
}

fn usdc(env: &Env) -> token::TokenClient<'_> {
    token::TokenClient::new(env, &role(env, Key::Token))
}

/// Closes a job. State is saved before any money moves.
fn pay_out(env: &Env, job_id: &BytesN<32>, job: &Job, to_customer: i128) {
    save(env, job_id, job);
    let to_treasury = job.amount - job.spent - to_customer;
    let me = env.current_contract_address();
    let token = usdc(env);
    if to_customer > 0 {
        token.transfer(&me, &job.customer, &to_customer);
    }
    if to_treasury > 0 {
        token.transfer(&me, &role(env, Key::Treasury), &to_treasury);
    }
    PaidOut { job_id: job_id.clone(), to_customer, to_treasury }.publish(env);
}
