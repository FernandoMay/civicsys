#![cfg(test)]

use super::*;
use soroban_sdk::{BytesN, Env, Vec};

fn decimal_to_be32(input: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for digit in input.bytes() {
        assert!(digit.is_ascii_digit());
        let mut carry = (digit - b'0') as u16;
        for byte in out.iter_mut().rev() {
            let value = (*byte as u16) * 10 + carry;
            *byte = (value & 0xff) as u8;
            carry = value >> 8;
        }
        assert_eq!(carry, 0, "decimal fixture exceeds 256 bits");
    }
    out
}

fn g1(env: &Env, x: &str, y: &str) -> BytesN<64> {
    let mut bytes = [0u8; 64];
    bytes[..32].copy_from_slice(&decimal_to_be32(x));
    bytes[32..].copy_from_slice(&decimal_to_be32(y));
    BytesN::from_array(env, &bytes)
}

// Soroban BN254 Fq2 order: c0 || c1 for X, then c0 || c1 for Y. The gnark
// fixture lists c1 first, so the arguments are still (x1, x0, y1, y0) and the
// serialisation swaps them. Measured, not guessed: with c1 first the host
// rejects the point as not on the curve; with c0 first the pairing verifies.
fn g2(env: &Env, x1: &str, x0: &str, y1: &str, y0: &str) -> BytesN<128> {
    let mut bytes = [0u8; 128];
    bytes[0..32].copy_from_slice(&decimal_to_be32(x0));
    bytes[32..64].copy_from_slice(&decimal_to_be32(x1));
    bytes[64..96].copy_from_slice(&decimal_to_be32(y0));
    bytes[96..128].copy_from_slice(&decimal_to_be32(y1));
    BytesN::from_array(env, &bytes)
}

fn fixture(env: &Env) -> (VerificationKey, BytesN<64>, BytesN<128>, BytesN<64>, Vec<BytesN<32>>) {
    // Public interoperability fixture from stellar/soroban-examples
    // groth16_verifier/contracts/bn254_verifier/tests/data/gnark.
    let vk = VerificationKey {
        alpha: g1(
            env,
            "4592024783032523825321370657813052719357155862576149725617148083167624553364",
            "7354654401951562204786563161592358714522149645865482796012997146439568811550",
        ),
        beta: g2(
            env,
            "8907557609605747243522561230074804115555428969529640738522743517099392297948",
            "1779691357502248230940537424815423254317470574257173772488420519981040352485",
            "16735591600072134299711144973364645151170029118303476286498971253101943525991",
            "9855265336570545528006713790490411290569862084079092463835794696767307841854",
        ),
        gamma: g2(
            env,
            "14824389515349375559100322566103603138678796791824276679058171817233995390748",
            "11926909307089028084580889613946813762854698360524350885590357928751604112148",
            "1017938255388661271504399109180183862834593921891519638232661168225041518766",
            "11129791144165101614951589504323426015881846040398052265325752069048382581616",
        ),
        delta: g2(
            env,
            "8563942200196497284434834635912303626893795352341374639622262530664743136331",
            "21101203149905594830646167876685606402992457666090482716790544606214163510522",
            "11973577997405511149447656133910584807067208613537173755198183966397446429445",
            "4547041929461183375227393451026764149915422182565834100704580984828331394824",
        ),
        ic: {
            let mut values = Vec::new(env);
            values.push_back(g1(
                env,
                "10817199594690294732322698273819189801792564835057005511725540020372236292352",
                "1558795818627746303517028560750864728849819736810981579078220789094953760020",
            ));
            values.push_back(g1(
                env,
                "14744301390205694482893250580859980495188672602481482201071547796142493180406",
                "21157935253125148964248465826139824418381235722503019213694160332493448696210",
            ));
            values
        },
    };

    let proof_a = g1(
        env,
        "19183589460475015520744452748804342323349556559415534963620622477877446395087",
        "9242027285019694204253652632037247448462086947664211246488136599459204992110",
    );
    let proof_b = g2(
        env,
        "110428572678067909315303973858150675457072879300628613272641613415678809444",
        "7455750192216050440146969199454480611370836895941904837975271448197860320667",
        "10405197499227530166000231680743751980273436656488115779947512821958268822530",
        "16763240203122801485150419465601025987504063127818765945058927513406235834086",
    );
    let proof_c = g1(
        env,
        "10714855899767996366502027755601633912150400499137852217934973322237764358669",
        "21381277757458584685222475266759143659685456934125891451937194024757617668620",
    );
    let mut inputs = Vec::new(env);
    inputs.push_back(BytesN::from_array(
        env,
        &decimal_to_be32("35"),
    ));
    (vk, proof_a, proof_b, proof_c, inputs)
}

fn deploy(
    env: &Env,
    vk: VerificationKey,
) -> ContractClient<'_> {
    let id = env.register(Contract, (vk,));
    ContractClient::new(env, &id)
}

#[test]
fn verifies_a_real_bn254_groth16_pairing_fixture() {
    let env = Env::default();
    let (vk, a, b, c, inputs) = fixture(&env);
    let client = deploy(&env, vk);
    assert!(client.verify_proof(&a, &b, &c, &inputs));
}

#[test]
fn rejects_a_tampered_public_input() {
    let env = Env::default();
    let (vk, a, b, c, _) = fixture(&env);
    let client = deploy(&env, vk);
    let mut wrong = Vec::new(&env);
    wrong.push_back(BytesN::from_array(&env, &decimal_to_be32("22")));
    assert!(!client.verify_proof(&a, &b, &c, &wrong));
}

#[test]
fn rejects_wrong_public_input_count() {
    let env = Env::default();
    let (vk, a, b, c, _) = fixture(&env);
    let client = deploy(&env, vk);
    let empty = Vec::new(&env);
    assert!(!client.verify_proof(&a, &b, &c, &empty));
}

#[test]
fn rejects_noncanonical_public_input() {
    let env = Env::default();
    let (vk, a, b, c, _) = fixture(&env);
    let client = deploy(&env, vk);
    let invalid = BytesN::from_array(&env, &[0xff; 32]);
    let mut inputs = Vec::new(&env);
    inputs.push_back(invalid);
    assert!(!client.verify_proof(&a, &b, &c, &inputs));
}
