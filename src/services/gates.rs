//! Application use case for gate decisions (P1-1 from the architecture review).
//!
//! All decision orchestration lives here — tenant check, policy check, guarded
//! transition, approval record, ledger append — so the HTTP handler only parses
//! transport input and maps the outcome. Future adapters (Rig tools, background
//! workers, CLI) must call this function rather than touching the stores directly,
//! which makes authorization bypass *structurally impossible* instead of a
//! convention. Framework-free by design (see `scripts/check_boundaries.sh`) and
//! unit-testable with the in-memory stores — no Loco, no LLM.

use chrono::Utc;

use crate::services::ledger::Ledger;
use crate::services::policy::{Action, Authorizer, Role};
use crate::services::tenancy::TenantRunIndex;
use crate::services::workflow::{
    self, ApprovalRecord, DecisionOutcome, GateDecision, GateId, RunStore,
};

/// Who is deciding, as already parsed/validated by the delivery layer.
pub struct DecisionContext {
    pub tenant_id: String,
    pub actor: String,
    pub role: Role,
    /// The role exactly as claimed on the transport (recorded verbatim in the ledger).
    pub role_label: String,
}

/// Typed failure of a decision attempt, ready for transport mapping.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecisionFailure {
    /// Run unknown or owned by another tenant (→ 404; never 403, so run ids do not
    /// leak across tenants).
    NotFound,
    /// Policy denied the role (→ 403).
    NotPermitted { code: &'static str },
    /// The transition itself is illegal (→ 409).
    Illegal { code: &'static str },
}

/// Orchestrate one gate decision end-to-end. The single write path for the chart's
/// `interrupt() → ApprovalLedger → resume` simulation.
#[allow(clippy::too_many_arguments)]
pub async fn submit_decision(
    tenants: &TenantRunIndex,
    store: &RunStore,
    ledger: &Ledger,
    authorizer: &Authorizer,
    ctx: &DecisionContext,
    run_id: &str,
    gate: GateId,
    decision: GateDecision,
) -> Result<DecisionOutcome, DecisionFailure> {
    // 1. data visibility — tenant scoping before anything else.
    if !tenants.can_read(&ctx.tenant_id, run_id) {
        return Err(DecisionFailure::NotFound);
    }
    // 2. policy-as-code (RBAC) — the only sanctioned authorization point.
    if let Err(refusal) = authorizer.check(ctx.role, Action::ApproveGate) {
        return Err(DecisionFailure::NotPermitted { code: refusal.code() });
    }
    // 3. guarded transition (Gate*_Norm validate-before-route + idempotency).
    let ont_version = store.get(run_id).await.map(|r| r.ont_version);
    let outcome = store
        .update(run_id, |run| workflow::apply_gate_decision(run, gate, decision))
        .await;
    let outcome = match outcome {
        None => return Err(DecisionFailure::NotFound),
        Some(Err(err)) => return Err(DecisionFailure::Illegal { code: err.code() }),
        Some(Ok(outcome)) => outcome,
    };
    // 4. governance records — real transitions only (replays never reach here).
    if outcome == DecisionOutcome::Applied {
        store
            .record_approval(
                run_id,
                ApprovalRecord {
                    gate: format!("{gate:?}"),
                    approver: ctx.actor.clone(),
                    role: ctx.role_label.clone(),
                    decision: format!("{decision:?}"),
                    created_at: Utc::now(),
                },
            )
            .await;
        ledger.append(
            &ctx.tenant_id,
            run_id,
            gate,
            &ctx.actor,
            &ctx.role_label,
            decision,
            None,
            ont_version.as_deref().unwrap_or("unknown"),
        );
    }
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::services::workflow::DeliveryIntent;

    #[tokio::test]
    async fn unauthorized_role_is_denied_before_any_mutation() {
        let tenants = TenantRunIndex::new();
        let store = RunStore::new();
        let ledger = Ledger::new();
        let auth = Authorizer::default_policy();
        let run = store.create(DeliveryIntent::New).await;
        tenants.register("t1", &run.id);
        let ctx = DecisionContext {
            tenant_id: "t1".to_string(),
            actor: "mallory".to_string(),
            role: Role::Coder,
            role_label: "Coder".to_string(),
        };
        let res = submit_decision(
            &tenants, &store, &ledger, &auth, &ctx, &run.id, GateId::Gate1, GateDecision::Approve,
        )
        .await;
        assert_eq!(
            res,
            Err(DecisionFailure::NotPermitted { code: "role_not_permitted" })
        );
        // nothing mutated, nothing recorded
        let view = store.view(&run.id).await.unwrap();
        assert!(view.approvals.is_empty());
        assert!(ledger.records_for("t1", &run.id).is_empty());
    }

    #[tokio::test]
    async fn other_tenant_gets_not_found() {
        let tenants = TenantRunIndex::new();
        let store = RunStore::new();
        let ledger = Ledger::new();
        let auth = Authorizer::default_policy();
        let run = store.create(DeliveryIntent::New).await;
        tenants.register("t1", &run.id);
        let ctx = DecisionContext {
            tenant_id: "t2".to_string(),
            actor: "eve".to_string(),
            role: Role::Approver,
            role_label: "Approver".to_string(),
        };
        assert_eq!(
            submit_decision(
                &tenants, &store, &ledger, &auth, &ctx, &run.id, GateId::Gate1,
                GateDecision::Approve
            )
            .await,
            Err(DecisionFailure::NotFound)
        );
    }

    #[tokio::test]
    async fn out_of_phase_decision_is_illegal() {
        let tenants = TenantRunIndex::new();
        let store = RunStore::new();
        let ledger = Ledger::new();
        let auth = Authorizer::default_policy();
        let run = store.create(DeliveryIntent::New).await;
        tenants.register("t1", &run.id);
        let ctx = DecisionContext {
            tenant_id: "t1".to_string(),
            actor: "sponsor".to_string(),
            role: Role::Sponsor,
            role_label: "Sponsor".to_string(),
        };
        assert_eq!(
            submit_decision(
                &tenants, &store, &ledger, &auth, &ctx, &run.id, GateId::Gate3,
                GateDecision::Approve
            )
            .await,
            Err(DecisionFailure::Illegal { code: "out_of_phase" })
        );
    }

    #[tokio::test]
    async fn replay_is_a_noop_with_a_single_ledger_record() {
        let tenants = TenantRunIndex::new();
        let store = RunStore::new();
        let ledger = Ledger::new();
        let auth = Authorizer::default_policy();
        let run = store.create(DeliveryIntent::New).await;
        tenants.register("t1", &run.id);
        let ctx = DecisionContext {
            tenant_id: "t1".to_string(),
            actor: "sponsor".to_string(),
            role: Role::Sponsor,
            role_label: "Sponsor".to_string(),
        };
        let first = submit_decision(
            &tenants, &store, &ledger, &auth, &ctx, &run.id, GateId::Gate1, GateDecision::Hold,
        )
        .await
        .unwrap();
        assert_eq!(first, DecisionOutcome::Applied);
        let second = submit_decision(
            &tenants, &store, &ledger, &auth, &ctx, &run.id, GateId::Gate1, GateDecision::Hold,
        )
        .await
        .unwrap();
        assert_eq!(second, DecisionOutcome::AlreadyApplied);
        // exactly one approval record and one ledger record, despite two posts
        let view = store.view(&run.id).await.unwrap();
        assert_eq!(view.approvals.len(), 1);
        assert_eq!(ledger.records_for("t1", &run.id).len(), 1);
    }
}
