//! Tenant scoping (review P0-1). Every run is owned by a tenant and all reads are
//! tenant-scoped by default, so one tenant cannot enumerate or read another's runs.
//! This is the simulation stand-in for the chart's "SQLite POC → PG+RLS prod" row-level
//! security, kept behind this index so a real store can replace it without touching
//! workflow code.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{Arc, PoisonError, RwLock};

/// The authenticated actor + tenant attached to a request. Simulated auth: HTTP headers
/// `X-Tenant` / `X-Actor` / `X-Role`; enforcement of *what a role may do* lives in
/// `policy::Authorizer`, enforcement of *what data it may see* lives here.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct TenantContext {
    pub tenant_id: String,
    pub subject: String,
    pub role: String,
}

/// Reverse index `run_id -> tenant_id`: the single source of truth for ownership.
/// Cheap clones share the same index (matches `SharedStore` conventions).
#[derive(Clone, Default)]
pub struct TenantRunIndex {
    owner_of: Arc<RwLock<HashMap<String, String>>>,
}

impl TenantRunIndex {
    pub fn new() -> Self {
        Self::default()
    }

    /// Claim ownership of a run. First writer wins; re-registration by another tenant
    /// is ignored (defence against id-collision hijacking).
    pub fn register(&self, tenant_id: &str, run_id: &str) {
        let mut map = self.owner_of.write().unwrap_or_else(PoisonError::into_inner);
        map.entry(run_id.to_string())
            .or_insert_with(|| tenant_id.to_string());
    }

    /// Owner of a run, if the run exists.
    pub fn owner_of(&self, run_id: &str) -> Option<String> {
        self.owner_of
            .read()
            .unwrap_or_else(PoisonError::into_inner)
            .get(run_id)
            .cloned()
    }

    /// All run ids belonging to `tenant_id` (sorted, so listing is deterministic).
    pub fn runs_for(&self, tenant_id: &str) -> Vec<String> {
        let map = self.owner_of.read().unwrap_or_else(PoisonError::into_inner);
        let mut ids: Vec<String> = map
            .iter()
            .filter(|(_, owner)| owner.as_str() == tenant_id)
            .map(|(id, _)| id.clone())
            .collect();
        ids.sort();
        ids
    }

    /// May this tenant read this run? Unknown runs are visible to nobody.
    pub fn can_read(&self, tenant_id: &str, run_id: &str) -> bool {
        self.owner_of(run_id).as_deref() == Some(tenant_id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tenant_sees_only_its_own_runs() {
        let idx = TenantRunIndex::new();
        idx.register("acme", "run-1");
        idx.register("acme", "run-2");
        idx.register("globex", "run-3");

        assert_eq!(
            idx.runs_for("acme"),
            vec!["run-1".to_string(), "run-2".to_string()]
        );
        assert!(idx.runs_for("globex").iter().all(|id| id != "run-1"));
        assert!(idx.runs_for("initech").is_empty());
    }

    #[test]
    fn cross_tenant_reads_are_denied() {
        let idx = TenantRunIndex::new();
        idx.register("acme", "run-1");
        assert!(idx.can_read("acme", "run-1"));
        assert!(!idx.can_read("globex", "run-1"));
        // an unknown run is visible to nobody, including the requester's own tenant
        assert!(!idx.can_read("acme", "missing"));
    }

    #[test]
    fn ownership_cannot_be_stolen_by_reregister() {
        let idx = TenantRunIndex::new();
        idx.register("acme", "run-1");
        idx.register("globex", "run-1"); // collision attempt
        assert_eq!(idx.owner_of("run-1").as_deref(), Some("acme"));
    }
}
