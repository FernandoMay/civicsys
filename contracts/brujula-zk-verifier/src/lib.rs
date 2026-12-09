#![no_std]

//! Immutable Groth16 verifier using Soroban's native BN254 host functions.
//!
//! The verification key is installed atomically by the contract constructor.
//! There is intentionally no setter and no caller-supplied verification key.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error,
    symbol_short, BytesN, Env, Vec,
    crypto::bn254::{Bn254G1Affine, Bn254G2Affine, Fr},
};

const KEY_VK: soroban_sdk::Symbol = symbol_short!("vk");
const TTL_THRESHOLD: u32 = 100_000;
const TTL_EXTEND_TO: u32 = 1_000_000;
const MAX_PUBLIC_INPUTS: u32 = 16;

// BN254 scalar-field modulus r, big-endian. Public inputs must be < r.
const BN254_FR_MODULUS: [u8; 32] = [
    0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29,
    0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x5d, 0x28,
    0x33, 0xe8, 0x48, 0x79, 0xb9, 0x70, 0x91, 0x43,
    0xe1, 0xf5, 0x93, 0xf0, 0x00, 0x00, 0x00, 0x01,
];

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    MissingVerificationKey = 1,
    MalformedVerificationKey = 2,
    WrongPublicInputCount = 3,
    NonCanonicalPublicInput = 4,
}

#[contracttype]
#[derive(Clone)]
pub struct VerificationKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    pub ic: Vec<BytesN<64>>,
}

#[contract]
pub struct Contract;

fn is_canonical_scalar(value: &BytesN<32>) -> bool {
    value.to_array() < BN254_FR_MODULUS
}

#[contractimpl]
impl Contract {
    /// Installs the immutable verification key. IC length must be nPublic + 1.
    /// For Brújula's circuit nPublic is four, so IC contains five G1 points.
    pub fn __constructor(env: Env, vk: VerificationKey) {
        if vk.ic.len() < 2 || vk.ic.len() > MAX_PUBLIC_INPUTS + 1 {
            panic_with_error!(&env, Error::MalformedVerificationKey);
        }
        env.storage().instance().set(&KEY_VK, &vk);
        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
    }

    /// Verify a Groth16 proof against the constructor-pinned verification key.
    ///
    /// Public inputs are canonical BN254 Fr elements in the circuit's declared
    /// order. Invalid pairings return false; malformed public inputs return an
    /// explicit error. Invalid curve encodings fail closed in the host function.
    pub fn verify_proof(
        env: Env,
        proof_a: BytesN<64>,
        proof_b: BytesN<128>,
        proof_c: BytesN<64>,
        public_inputs: Vec<BytesN<32>>,
    ) -> Result<bool, Error> {
        let vk: VerificationKey = env
            .storage()
            .instance()
            .get(&KEY_VK)
            .ok_or(Error::MissingVerificationKey)?;

        if public_inputs.len() > MAX_PUBLIC_INPUTS
            || public_inputs.len() + 1 != vk.ic.len()
        {
            return Err(Error::WrongPublicInputCount);
        }

        for input in public_inputs.iter() {
            if !is_canonical_scalar(&input) {
                return Err(Error::NonCanonicalPublicInput);
            }
        }

        let bn = env.crypto().bn254();
        let mut vk_x = Bn254G1Affine::from_bytes(vk.ic.get(0).unwrap());

        for (signal, point_bytes) in public_inputs.iter().zip(vk.ic.iter().skip(1)) {
            let scalar = Fr::from_bytes(signal);
            let point = Bn254G1Affine::from_bytes(point_bytes);
            let term = bn.g1_mul(&point, &scalar);
            vk_x = bn.g1_add(&vk_x, &term);
        }

        let a = Bn254G1Affine::from_bytes(proof_a);
        let b = Bn254G2Affine::from_bytes(proof_b);
        let c = Bn254G1Affine::from_bytes(proof_c);
        let neg_a = -a;

        let lhs = soroban_sdk::vec![&env, neg_a, Bn254G1Affine::from_bytes(vk.alpha), vk_x, c];
        let rhs = soroban_sdk::vec![
            &env,
            b,
            Bn254G2Affine::from_bytes(vk.beta),
            Bn254G2Affine::from_bytes(vk.gamma),
            Bn254G2Affine::from_bytes(vk.delta),
        ];

        env.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);

        Ok(bn.pairing_check(lhs, rhs))
    }

    /// Public, non-sensitive verifier metadata for deployment audits.
    pub fn public_input_capacity(_env: Env) -> u32 {
        MAX_PUBLIC_INPUTS
    }
}

mod test;
