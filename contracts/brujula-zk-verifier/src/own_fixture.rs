#![cfg(test)]
//! Generated from circuits/zk-vote/evidence/{verification_key,proof,public}.json.
//! Measured encoding: snarkjs lists Fq2 halves as c1||c0; Soroban expects
//! c0||c1, so both halves of every G2 coordinate are swapped (variant 3).
use super::*;
use soroban_sdk::{BytesN, Env, Vec};

fn be32(input: &str) -> [u8; 32] {
    let mut out = [0u8; 32];
    for digit in input.bytes() {
        assert!(digit.is_ascii_digit());
        let mut carry = (digit - b'0') as u16;
        for byte in out.iter_mut().rev() {
            let value = (*byte as u16) * 10 + carry;
            *byte = (value & 0xff) as u8;
            carry = value >> 8;
        }
        assert_eq!(carry, 0);
    }
    out
}

fn g1(env: &Env, x: &str, y: &str) -> BytesN<64> {
    let mut bytes = [0u8; 64];
    bytes[..32].copy_from_slice(&be32(x));
    bytes[32..].copy_from_slice(&be32(y));
    BytesN::from_array(env, &bytes)
}

fn g2(env: &Env, x0: &str, x1: &str, y0: &str, y1: &str) -> BytesN<128> {
    let mut bytes = [0u8; 128];
    bytes[0..32].copy_from_slice(&be32(x0));
    bytes[32..64].copy_from_slice(&be32(x1));
    bytes[64..96].copy_from_slice(&be32(y0));
    bytes[96..128].copy_from_slice(&be32(y1));
    BytesN::from_array(env, &bytes)
}

fn swap(env: &Env, bytes: &BytesN<128>, variant: u8) -> BytesN<128> {
    let src = bytes.to_array();
    let order: [usize; 4] = match variant {
        0 => [0, 1, 2, 3],
        1 => [1, 0, 2, 3],
        2 => [0, 1, 3, 2],
        _ => [1, 0, 3, 2],
    };
    let mut out = [0u8; 128];
    for (i, from) in order.iter().enumerate() {
        out[i * 32..(i + 1) * 32].copy_from_slice(&src[from * 32..(from + 1) * 32]);
    }
    BytesN::from_array(env, &out)
}

fn fixture(env: &Env) -> (VerificationKey, BytesN<64>, BytesN<128>, BytesN<64>, Vec<BytesN<32>>) {
    let vk = VerificationKey {
        alpha: g1(env, "3842679210868779092873857805623528449601005879832892507730756172873087581777", "4615057355079896393027436035338351700701443463694049481335097538411997625787"),
        beta: g2(env, "4126529087013353404062251818371214809978640552031226989774940361009725607278", "14339769465904086288651899805554936160628766627045981651735573764226924100620", "16245559585156564836152195371979717893274049906758301231380636986317285230047", "15821727098370673832536131872057526634183491630702791886160664914792077539387"),
        gamma: g2(env, "10857046999023057135944570762232829481370756359578518086990519993285655852781", "11559732032986387107991004021392285783925812861821192530917403151452391805634", "8495653923123431417604973247489272438418190587263600148770280649306958101930", "4082367875863433681332203403145435568316851327593401208105741076214120093531"),
        delta: g2(env, "7455024061416576839828207761202034863689339707460880635085524367859212571258", "20834239392391609212846417613993025063871641240507234347076883915226982130715", "1053079087832545137092495929377524382962017134541911107921997762584676660849", "19435585129823847536386334053708296588634228378387203775786618585048053098000"),
        ic: {
            let mut values = Vec::new(env);
            values.push_back(g1(env, "9613871344082678019866058995100175291995961040064561391752101658086558511537", "14271027776040626420566461114607449679633810448205983353160664399419692500791"));
            values.push_back(g1(env, "13163864832125781947894301245498643720203619217238934738455220317091436728634", "3418587687630653288681202873166537572475807916082712027245806276771173661275"));
            values.push_back(g1(env, "5333785598005059192901304773129596186994839443217763284691227333584099522276", "14034466096378604014549624415523250797427334218036327828308122823196295825183"));
            values.push_back(g1(env, "8697817811176984520426798994597631735160400423074758195683228788346517221834", "10914354420052904970835844644935040484129213705495874932301542217654873952890"));
            values.push_back(g1(env, "17798460862499244699293643118632527621819586859223913430967562430807198461998", "10455630215115114175008316673742747618739096274882488992379329851105376185244"));
            values
        },
    };
    let proof_a = g1(env, "14275193870418175044675171580148445305974760327885788736013121942529628811001", "21583762307036496401502089637860978208328674457998658960845390331385119515346");
    let proof_b = g2(env, "2399069076780678605124300064333845961965964662614856978055923570460797799685", "9512144390915817893800890873877462440462968297801992551329747720856391749611", "11006460507349277265106181726127758435773963933584496273299457781288823294725", "12965231709966479613490668804737049493947335261289451602656898715416861761522");
    let proof_c = g1(env, "7987249072873455205157173481115521290988377334592356758660960131095103225040", "20252527287214462760282881742489171934122749840497904861940190641276285433667");
    let mut inputs = Vec::new(env);
    inputs.push_back(BytesN::from_array(env, &be32("42")));
    inputs.push_back(BytesN::from_array(env, &be32("2207614182654898064725242323541687208710004220009175292671766151229193855098")));
    inputs.push_back(BytesN::from_array(env, &be32("2")));
    inputs.push_back(BytesN::from_array(env, &be32("15230615227897376652644776263513105920662962034279698342434096198783117012306")));
    (vk, proof_a, proof_b, proof_c, inputs)
}

fn experiment(variant: u8) {
    let env = Env::default();
    let (vk0, a, b, c, inputs) = fixture(&env);
    let vk = VerificationKey {
        alpha: vk0.alpha,
        beta: swap(&env, &vk0.beta, variant),
        gamma: swap(&env, &vk0.gamma, variant),
        delta: swap(&env, &vk0.delta, variant),
        ic: vk0.ic,
    };
    let b2 = swap(&env, &b, variant);
    let id = env.register(Contract, (vk,));
    let client = ContractClient::new(&env, &id);
    assert!(client.verify_proof(&a, &b2, &c, &inputs), "variant {variant} did not verify");
}

#[test]
fn our_groth16_proof_verifies_on_soroban() {
    experiment(3);
}

#[test]
fn our_proof_is_rejected_when_the_choice_changes() {
    let env = Env::default();
    let (vk0, a, b, c, mut inputs) = fixture(&env);
    let vk = VerificationKey {
        alpha: vk0.alpha,
        beta: swap(&env, &vk0.beta, 3),
        gamma: swap(&env, &vk0.gamma, 3),
        delta: swap(&env, &vk0.delta, 3),
        ic: vk0.ic,
    };
    let b2 = swap(&env, &b, 3);
    // choice is the third public input; flip 2 -> 1
    inputs.set(2, BytesN::from_array(&env, &be32("1")));
    let id = env.register(Contract, (vk,));
    let client = ContractClient::new(&env, &id);
    assert!(!client.verify_proof(&a, &b2, &c, &inputs));
}
