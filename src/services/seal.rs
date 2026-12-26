//! Seal service + tamper guard (P0-4). Uses `sha2` (already in Cargo.lock) to compute
//! content-addressed seals over artifacts + ontology, and to detect post-seal tampering
//! (the chart's `TamperGuard` / `MutationPolicy`). This is the trust primitive that lets a
//! "false green" (a sealed test edited to pass) be caught by hash mismatch.

use sha2::{Digest, Sha256};

/// A canonical (path, content) pair that participates in a seal.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SealInput {
    pub path: String,
    pub content: String,
}

fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

/// Sort + serialize deterministically so identical content always hashes identically,
/// regardless of caller ordering.
fn canonical(items: &[SealInput]) -> String {
    let mut sorted = items.to_vec();
    sorted.sort_by(|a, b| a.path.cmp(&b.path));
    let mut buf = String::new();
    for item in &sorted {
        buf.push_str(&item.path);
        buf.push('\n');
        buf.push_str(&item.content);
        buf.push('\n');
    }
    buf
}

/// SHA-256 of the canonical artifact set — the `test_suite_sha256` / `ont_v` seal.
pub fn compute_seal(items: &[SealInput]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(canonical(items).as_bytes());
    to_hex(&hasher.finalize())
}

/// `TamperGuard`: recompute the seal over current files and compare to the recorded seal.
/// Returns `true` when the content is unchanged (no tamper).
pub fn verify_seal(original_seal: &str, current: &[SealInput]) -> bool {
    compute_seal(current) == original_seal
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample() -> Vec<SealInput> {
        vec![
            SealInput {
                path: "tests/sealed_a.rs".into(),
                content: "assert!(true)".into(),
            },
            SealInput {
                path: "ont/v1.yaml".into(),
                content: "nouns: [x]".into(),
            },
        ]
    }

    #[test]
    fn seal_is_deterministic_and_order_invariant() {
        let a = compute_seal(&sample());
        let mut rev = sample();
        rev.reverse();
        let b = compute_seal(&rev);
        assert_eq!(a, b, "seal must not depend on input order");
    }

    #[test]
    fn tamper_is_detected() {
        let seal = compute_seal(&sample());
        let mut tampered = sample();
        tampered[0].content = "assert!(false)".into(); // coder edits a sealed test
        assert!(!verify_seal(&seal, &tampered));
        // the original still verifies
        assert!(verify_seal(&seal, &sample()));
    }
}
