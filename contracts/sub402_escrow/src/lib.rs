#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, token, Address, BytesN, Env,
};

const MAX_TTL_LEDGERS: u32 = 17_280; // ~24 hours at ~5s/ledger

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidExpiry = 2,
    EscrowNotFound = 3,
    AlreadyFinalized = 4,
    Expired = 5,
    NotExpired = 6,
    EmptyReceiptHash = 7,
    ReceiptReplay = 8,
    Overflow = 9,
}

#[contracttype]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum EscrowStatus {
    Locked = 0,
    Settled = 1,
    Refunded = 2,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SubscriptionEscrow {
    pub id: u64,
    pub subscriber: Address,
    pub issuer: Address,
    pub token: Address,
    pub amount: i128,
    pub merchant_hash: BytesN<32>,
    pub receipt_hash: BytesN<32>,
    pub expiry_ledger: u32,
    pub status: EscrowStatus,
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    NextId,
    Escrow(u64),
    SettledReceipt(BytesN<32>),
}

#[contract]
pub struct Sub402EscrowContract;

#[contractimpl]
impl Sub402EscrowContract {
    /// Lock an exact-amount subscription payment in escrow for a single merchant.
    pub fn lock_for_subscription(
        env: Env,
        subscriber: Address,
        issuer: Address,
        token: Address,
        amount: i128,
        merchant_hash: BytesN<32>,
        ttl_ledgers: u32,
    ) -> Result<u64, Error> {
        subscriber.require_auth();

        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        if ttl_ledgers == 0 || ttl_ledgers > MAX_TTL_LEDGERS {
            return Err(Error::InvalidExpiry);
        }

        let current_ledger = env.ledger().sequence();
        let expiry_ledger = current_ledger
            .checked_add(ttl_ledgers)
            .ok_or(Error::Overflow)?;

        let token_client = token::Client::new(&env, &token);
        token_client.transfer(&subscriber, &env.current_contract_address(), &amount);

        let next_id: u64 = env
            .storage()
            .persistent()
            .get(&DataKey::NextId)
            .unwrap_or(1u64);
        let updated_id = next_id.checked_add(1).ok_or(Error::Overflow)?;

        let escrow = SubscriptionEscrow {
            id: next_id,
            subscriber,
            issuer,
            token,
            amount,
            merchant_hash,
            receipt_hash: BytesN::from_array(&env, &[0u8; 32]),
            expiry_ledger,
            status: EscrowStatus::Locked,
        };

        env.storage()
            .persistent()
            .set(&DataKey::Escrow(next_id), &escrow);
        env.storage().persistent().set(&DataKey::NextId, &updated_id);

        Ok(next_id)
    }

    /// Release escrowed funds to the issuer only when a non-zero, unspent SHA-256 receipt hash is provided.
    pub fn settle_with_receipt(
        env: Env,
        escrow_id: u64,
        receipt_hash: BytesN<32>,
    ) -> Result<(), Error> {
        let mut escrow: SubscriptionEscrow = env
            .storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(Error::EscrowNotFound)?;

        if escrow.status != EscrowStatus::Locked {
            return Err(Error::AlreadyFinalized);
        }
        if env.ledger().sequence() > escrow.expiry_ledger {
            return Err(Error::Expired);
        }

        escrow.issuer.require_auth();

        let zero_hash = BytesN::from_array(&env, &[0u8; 32]);
        if receipt_hash == zero_hash {
            return Err(Error::EmptyReceiptHash);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::SettledReceipt(receipt_hash.clone()))
        {
            return Err(Error::ReceiptReplay);
        }

        env.storage()
            .persistent()
            .set(&DataKey::SettledReceipt(receipt_hash.clone()), &true);

        escrow.receipt_hash = receipt_hash;
        escrow.status = EscrowStatus::Settled;
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(escrow_id), &escrow);

        let token_client = token::Client::new(&env, &escrow.token);
        token_client.transfer(&env.current_contract_address(), &escrow.issuer, &escrow.amount);

        Ok(())
    }

    /// Immediate fail-closed refund triggered by the issuer when merchant checkout fails.
    pub fn refund_on_checkout_failure(env: Env, escrow_id: u64) -> Result<(), Error> {
        let mut escrow: SubscriptionEscrow = env
            .storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(Error::EscrowNotFound)?;

        if escrow.status != EscrowStatus::Locked {
            return Err(Error::AlreadyFinalized);
        }

        escrow.issuer.require_auth();

        escrow.status = EscrowStatus::Refunded;
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(escrow_id), &escrow);

        let token_client = token::Client::new(&env, &escrow.token);
        token_client.transfer(
            &env.current_contract_address(),
            &escrow.subscriber,
            &escrow.amount,
        );

        Ok(())
    }

    /// Permissionless refund once the escrow TTL ledger has passed without settlement.
    pub fn auto_refund(env: Env, escrow_id: u64) -> Result<(), Error> {
        let mut escrow: SubscriptionEscrow = env
            .storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(Error::EscrowNotFound)?;

        if escrow.status != EscrowStatus::Locked {
            return Err(Error::AlreadyFinalized);
        }
        if env.ledger().sequence() <= escrow.expiry_ledger {
            return Err(Error::NotExpired);
        }

        escrow.status = EscrowStatus::Refunded;
        env.storage()
            .persistent()
            .set(&DataKey::Escrow(escrow_id), &escrow);

        let token_client = token::Client::new(&env, &escrow.token);
        token_client.transfer(
            &env.current_contract_address(),
            &escrow.subscriber,
            &escrow.amount,
        );

        Ok(())
    }

    pub fn get_escrow(env: Env, escrow_id: u64) -> Result<SubscriptionEscrow, Error> {
        env.storage()
            .persistent()
            .get(&DataKey::Escrow(escrow_id))
            .ok_or(Error::EscrowNotFound)
    }

    pub fn is_receipt_settled(env: Env, receipt_hash: BytesN<32>) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::SettledReceipt(receipt_hash))
    }
}

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::{
        testutils::{Address as _, Ledger},
        token::{Client as TokenClient, StellarAssetClient},
        Env,
    };

    fn setup_env() -> (
        Env,
        Sub402EscrowContractClient<'static>,
        Address,
        Address,
        Address,
        TokenClient<'static>,
    ) {
        let env = Env::default();
        env.mock_all_auths();
        env.ledger().with_mut(|l| {
            l.sequence_number = 100;
        });

        let contract_id = env.register(Sub402EscrowContract, ());
        let client = Sub402EscrowContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let subscriber = Address::generate(&env);
        let issuer = Address::generate(&env);

        let sac = env.register_stellar_asset_contract_v2(admin);
        let token_id = sac.address();
        let sac_client = StellarAssetClient::new(&env, &token_id);
        let token_client = TokenClient::new(&env, &token_id);

        sac_client.mint(&subscriber, &1_000_000_000); // 100 USDC (7 decimals)

        (env, client, subscriber, issuer, token_id, token_client)
    }

    #[test]
    fn test_lock_and_settle_with_receipt() {
        let (env, client, subscriber, issuer, token_id, token_client) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[7u8; 32]);
        let receipt_hash = BytesN::from_array(&env, &[42u8; 32]);

        let escrow_id = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &200_000_000, // $20.00
            &merchant_hash,
            &120,
        );
        assert_eq!(escrow_id, 1);
        assert_eq!(token_client.balance(&subscriber), 800_000_000);

        client.settle_with_receipt(&escrow_id, &receipt_hash);
        assert_eq!(token_client.balance(&issuer), 200_000_000);
        assert!(client.is_receipt_settled(&receipt_hash));

        let stored = client.get_escrow(&escrow_id);
        assert_eq!(stored.status, EscrowStatus::Settled);
        assert_eq!(stored.receipt_hash, receipt_hash);
    }

    #[test]
    fn test_receipt_replay_rejected() {
        let (env, client, subscriber, issuer, token_id, _) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[7u8; 32]);
        let receipt_hash = BytesN::from_array(&env, &[99u8; 32]);

        let id1 = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &100_000_000,
            &merchant_hash,
            &100,
        );
        client.settle_with_receipt(&id1, &receipt_hash);

        let id2 = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &100_000_000,
            &merchant_hash,
            &100,
        );
        let res = client.try_settle_with_receipt(&id2, &receipt_hash);
        assert!(res.is_err());
    }

    #[test]
    fn test_zero_receipt_rejected() {
        let (env, client, subscriber, issuer, token_id, _) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[7u8; 32]);
        let zero_hash = BytesN::from_array(&env, &[0u8; 32]);

        let id1 = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &100_000_000,
            &merchant_hash,
            &100,
        );
        let res = client.try_settle_with_receipt(&id1, &zero_hash);
        assert!(res.is_err());
    }

    #[test]
    fn test_auto_refund_after_expiry() {
        let (env, client, subscriber, issuer, token_id, token_client) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[5u8; 32]);

        let id1 = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &200_000_000,
            &merchant_hash,
            &50,
        );
        assert!(client.try_auto_refund(&id1).is_err());

        env.ledger().with_mut(|l| {
            l.sequence_number = 151;
        });

        client.auto_refund(&id1);
        assert_eq!(token_client.balance(&subscriber), 1_000_000_000);
        assert_eq!(client.get_escrow(&id1).status, EscrowStatus::Refunded);
    }

    #[test]
    fn test_refund_on_checkout_failure() {
        let (env, client, subscriber, issuer, token_id, token_client) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[8u8; 32]);

        let id1 = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &154_900_000,
            &merchant_hash,
            &100,
        );
        client.refund_on_checkout_failure(&id1);
        assert_eq!(token_client.balance(&subscriber), 1_000_000_000);
        assert_eq!(client.get_escrow(&id1).status, EscrowStatus::Refunded);
    }

    #[test]
    fn test_invalid_amount_and_ttl_rejected() {
        let (env, client, subscriber, issuer, token_id, _) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[1u8; 32]);

        assert!(client
            .try_lock_for_subscription(&subscriber, &issuer, &token_id, &0, &merchant_hash, &50)
            .is_err());
        assert!(client
            .try_lock_for_subscription(
                &subscriber,
                &issuer,
                &token_id,
                &100_000_000,
                &merchant_hash,
                &0
            )
            .is_err());
        assert!(client
            .try_lock_for_subscription(
                &subscriber,
                &issuer,
                &token_id,
                &100_000_000,
                &merchant_hash,
                &(MAX_TTL_LEDGERS + 1)
            )
            .is_err());
    }

    #[test]
    fn test_expired_escrow_settle_rejected() {
        let (env, client, subscriber, issuer, token_id, _) = setup_env();
        let merchant_hash = BytesN::from_array(&env, &[9u8; 32]);
        let receipt_hash = BytesN::from_array(&env, &[11u8; 32]);

        let id1 = client.lock_for_subscription(
            &subscriber,
            &issuer,
            &token_id,
            &100_000_000,
            &merchant_hash,
            &10,
        );
        env.ledger().with_mut(|l| {
            l.sequence_number = 111;
        });

        assert!(client.try_settle_with_receipt(&id1, &receipt_hash).is_err());
    }
}
