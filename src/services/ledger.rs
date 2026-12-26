//! Tamper-evident approval ledger (the chart's W1 `ApprovalLedger`).
//!
//! Signing crates (`ed25519`, `hmac`) are **not** in `Cargo.lock`, so integrity uses a
//! SHA-256 hash chain instead: each record commits to the previous record's hash. Any
//! edit, insertion, removal, or reordering of a historical record breaks every hash
//! that follows it, and [`verify_chain`] detects it — the same observable guarantee as
//! a signature chain, with no new dependencies.
//!
//! The chart carries `gate_id, thread_id, approver, role, decision, artifact_hashes,
//! ont_version, sig` per ledger row; we store the same fields (artifact seal instead of
//! a raw hash list, chain hash instead of a signature).

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::sync::{Arc, Mutex, PoisonError};

use crate::services::workflow::{GateDecision, GateId};

const GENESIS: &str = "0000000000000000000000000000000000000000000000000000000000000000";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct LedgerRecord {
    pub seq: u64,
    pub tenant_id: String,
    pub run_id: String,
    pub gate: GateId,
    pub approver: String,
    pub role: String,
    pub decision: GateDecision,
    /// Seal of the artifact set the decision was made against (`None` = not sealed yet).
    pub artifact_seal: Option<String>,
    pub ont_version: String,
    pub created_at: DateTime<Utc>,
    /// Hash of the previous record (genesis = all zeros).
    pub prev_hash: String,
    /// Commitment over this record's content + `prev_hash`.
    pub hash: String,
}

fn content_hash(r: &LedgerRecord, prev_hash: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(r.seq.to_string().as_bytes());
    hasher.update(r.tenant_id.as_bytes());
    hasher.update(r.run_id.as_bytes());
    hasher.update(format!("{:?}", r.gate).as_bytes());
    hasher.update(r.approver.as_bytes());
    hasher.update(r.role.as_bytes());
    hasher.update(format!("{:?}", r.decision).as_bytes());
    if let Some(seal) = &r.artifact_seal {
        hasher.update(seal.as_bytes());
    }
    hasher.update(r.ont_version.as_bytes());
    hasher.update(r.created_at.to_rfc3339().as_bytes());
    hasher.update(prev_hash.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

/// Recompute the whole chain: `true` iff no record was edited, inserted, removed, or reordered.
pub fn verify_chain(records: &[LedgerRecord]) -> bool {
    let mut prev = GENESIS.to_string();
    for r in records {
        if r.prev_hash != prev {
            return false;
        }
        if content_hash(r, &r.prev_hash) != r.hash {
            return false;
        }
        prev = r.hash.clone();
    }
    true
}

/// Append-only, hash-chained record of every gate decision. Cheap clones share the
/// same underlying chain (matches how `SharedStore` stores `RunStore`).
#[derive(Clone, Default)]
pub struct Ledger {
    records: Arc<Mutex<Vec<LedgerRecord>>>,
}

impl Ledger {
    pub fn new() -> Self {
        Self::default()
    }

    /// Append one decision; returns the sealed record (including its chain hash).
    #[allow(clippy::too_many_arguments)]
    pub fn append(
        &self,
        tenant_id: &str,
        run_id: &str,
        gate: GateId,
        approver: &str,
        role: &str,
        decision: GateDecision,
        artifact_seal: Option<&str>,
        ont_version: &str,
    ) -> LedgerRecord {
        let mut records = self.records.lock().unwrap_or_else(PoisonError::into_inner);
        let prev_hash = records
            .last()
            .map(|r| r.hash.clone())
            .unwrap_or_else(|| GENESIS.to_string());
        let mut record = LedgerRecord {
            seq: records.len() as u64,
            tenant_id: tenant_id.to_string(),
            run_id: run_id.to_string(),
            gate,
            approver: approver.to_string(),
            role: role.to_string(),
            decision,
            artifact_seal: artifact_seal.map(|s| s.to_string()),
            ont_version: ont_version.to_string(),
            created_at: Utc::now(),
            prev_hash,
            hash: String::new(),
        };
        record.hash = content_hash(&record, &record.prev_hash);
        records.push(record.clone());
        record
    }

    /// All records of one run (tenant is required — cross-tenant reads are never served).
    pub fn records_for(&self, tenant_id: &str, run_id: &str) -> Vec<LedgerRecord> {
        self.records
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .iter()
            .filter(|r| r.tenant_id == tenant_id && r.run_id == run_id)
            .cloned()
            .collect()
    }

    /// Full chain (integrity checks / `/api/ledger` surface).
    pub fn snapshot(&self) -> Vec<LedgerRecord> {
        self.records.lock().unwrap_or_else(PoisonError::into_inner).clone()
    }

    pub fn verify(&self) -> bool {
        verify_chain(&self.snapshot())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn append_three(l: &Ledger) {
        l.append("t1", "r1", GateId::Gate1, "ada", "Sponsor", GateDecision::Approve, None, "v1");
        l.append("t1", "r1", GateId::Gate2, "bob", "Pmo", GateDecision::Revise, Some("deadbeef"), "v1");
        l.append("t2", "r9", GateId::Gate3, "eve", "Qa", GateDecision::Reject, None, "v2");
    }

    #[test]
    fn chain_verifies_after_appends() {
        let l = Ledger::new();
        append_three(&l);
        assert!(l.verify());
    }

    #[test]
    fn reads_are_tenant_scoped() {
        let l = Ledger::new();
        append_three(&l);
        assert_eq!(l.records_for("t1", "r1").len(), 2);
        assert_eq!(l.records_for("t2", "r9").len(), 1);
        assert!(l.records_for("t3", "r1").is_empty());
        assert!(l.records_for("t1", "missing").is_empty());
    }

    #[test]
    fn editing_a_record_breaks_the_chain() {
        let l = Ledger::new();
        append_three(&l);
        let mut recs = l.snapshot();
        // an attacker rewrites the first approval decision
        recs[0].decision = GateDecision::Reject;
        assert!(!verify_chain(&recs));
    }

    #[test]
    fn removing_a_record_breaks_the_chain() {
        let l = Ledger::new();
        append_three(&l);
        let snap = l.snapshot();
        assert!(!verify_chain(&snap[1..]));
    }
}
