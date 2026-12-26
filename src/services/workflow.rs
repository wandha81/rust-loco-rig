//! Workflow run state machine for the RIMORA SDLC simulation (P0-2).
//!
//! This is the heart of the simulation: an explicit, persistent `WorkflowRun` plus pure
//! transition functions that mirror the mermaid chart's edge labels (APPROVE / REVISE /
//! HOLD / REJECT, and the breaker "1-2 / 3 / 4+" routing). Keeping the routers *pure*
//! means every gate edge is unit-testable with no HTTP or LLM.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Arc;
use tokio::sync::{Mutex, RwLock};
use uuid::Uuid;

// ---------------------------------------------------------------------------
// Domain enums
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DeliveryIntent {
    New,
    Enhancement,
    BugFix,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[allow(dead_code)]
pub enum Phase {
    Ph01,
    Ph02,
    Ph03,
    Ph04,
    Ph05,
    Ph06,
    Ph07,
    Ph08,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[allow(dead_code)]
pub enum GateId {
    Gate1,
    Gate2,
    Gate3,
    Shell,
    Emergency,
    Change,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum GateDecision {
    Approve,
    Revise,
    Hold,
    Reject,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum SealStatus {
    Unsealed,
    Sealed,
    Waived,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum RunStatus {
    Running,
    WaitingForGate(GateId),
    OnHold,
    Escalated,
    ClosedDone,
    ClosedCancelled,
}

// ---------------------------------------------------------------------------
// Typed artefacts (validated, not trusted)
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Gate1State {
    pub feasible: bool,
    pub investment_approved: bool,
    pub scope_refs: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Gate2State {
    pub design_approved: bool,
    pub tdd_contract_sha256: String,
    pub ont_version: String,
    pub rtm_bound: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Gate3State {
    pub release_approved: bool,
    pub critical_defects: u32,
    pub ont_parity: bool,
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct WorkflowRun {
    pub id: String,
    pub created_at: DateTime<Utc>,
    pub delivery_intent: DeliveryIntent,
    pub phase: Phase,
    pub status: RunStatus,
    pub ont_version: String,
    pub test_suite_sha256: Option<String>,
    pub seal_status: SealStatus,
    pub gate1: Option<GateDecision>,
    pub gate2: Option<GateDecision>,
    pub gate3: Option<GateDecision>,
    pub breaker_counters: HashMap<String, u32>,
    pub budget_spent_usd: f64,
}

impl WorkflowRun {
    pub fn new(intent: DeliveryIntent) -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            created_at: Utc::now(),
            delivery_intent: intent,
            phase: Phase::Ph01,
            status: RunStatus::Running,
            ont_version: "v1".to_string(),
            test_suite_sha256: None,
            seal_status: SealStatus::Unsealed,
            gate1: None,
            gate2: None,
            gate3: None,
            breaker_counters: HashMap::new(),
            budget_spent_usd: 0.0,
        }
    }

    /// Bump a breaker counter (T0b). Returns the new value.
    pub fn bump_breaker(&mut self, name: &str) -> u32 {
        let n = self.breaker_counters.entry(name.to_string()).or_insert(0);
        *n += 1;
        *n
    }
}

// ---------------------------------------------------------------------------
// Pure transition / router functions (mirror the chart's edge labels)
// ---------------------------------------------------------------------------

/// Gate 1: Feasibility & Investment.
/// APPROVE→PH03 · REVISE→PH02 · HOLD→OnHold · REJECT→ClosedCancelled.
pub fn next_after_gate1(run: &mut WorkflowRun, decision: GateDecision) {
    run.gate1 = Some(decision);
    match decision {
        GateDecision::Approve => {
            run.phase = Phase::Ph03;
            run.status = RunStatus::Running;
        }
        GateDecision::Revise => {
            run.phase = Phase::Ph02;
            run.status = RunStatus::Running;
        }
        GateDecision::Hold => run.status = RunStatus::OnHold,
        GateDecision::Reject => run.status = RunStatus::ClosedCancelled,
    }
}

/// Gate 2: Design & Test Contract. On APPROVE the test-suite + ontology are sealed.
/// APPROVE→(seal)→PH04 · REVISE→PH03 · HOLD/REJECT→OnHold.
pub fn next_after_gate2(run: &mut WorkflowRun, decision: GateDecision) {
    run.gate2 = Some(decision);
    match decision {
        GateDecision::Approve => {
            run.seal_status = SealStatus::Sealed;
            run.phase = Phase::Ph04;
            run.status = RunStatus::Running;
        }
        GateDecision::Revise => {
            run.phase = Phase::Ph03;
            run.status = RunStatus::Running;
        }
        GateDecision::Hold | GateDecision::Reject => run.status = RunStatus::OnHold,
    }
}

/// Gate 3: Release / Cutover. APPROVE closes the (governed) delivery; the separate Ops
/// workflow is deferred in this simulation kernel.
/// APPROVE→ClosedDone · REVISE/Defects→PH05 · HOLD/REJECT→OnHold.
pub fn next_after_gate3(run: &mut WorkflowRun, decision: GateDecision) {
    run.gate3 = Some(decision);
    match decision {
        GateDecision::Approve => {
            run.status = RunStatus::ClosedDone;
        }
        GateDecision::Revise => {
            run.phase = Phase::Ph05;
            run.status = RunStatus::Running;
        }
        GateDecision::Hold | GateDecision::Reject => run.status = RunStatus::OnHold,
    }
}

/// Append-only approval record (W1 columns: gate_id, run_id, approver, role, decision).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ApprovalRecord {
    pub gate: String,
    pub approver: String,
    pub role: String,
    pub decision: String,
    pub created_at: DateTime<Utc>,
}

/// API view of a run, including its approval ledger.
#[derive(Clone, Debug, Serialize)]
pub struct RunView {
    #[serde(flatten)]
    pub run: WorkflowRun,
    pub approvals: Vec<ApprovalRecord>,
}

// ---------------------------------------------------------------------------
// In-memory run store (swappable for SQLite / T0a checkpointer later)
// ---------------------------------------------------------------------------

#[derive(Clone, Default)]
pub struct RunStore {
    runs: Arc<RwLock<HashMap<String, Arc<Mutex<WorkflowRun>>>>>,
    ledger: Arc<Mutex<HashMap<String, Vec<ApprovalRecord>>>>,
}

impl RunStore {
    pub fn new() -> Self {
        Self::default()
    }

    pub async fn create(&self, intent: DeliveryIntent) -> WorkflowRun {
        let run = WorkflowRun::new(intent);
        let id = run.id.clone();
        self.runs
            .write()
            .await
            .insert(id, Arc::new(Mutex::new(run.clone())));
        run
    }

    pub async fn get(&self, id: &str) -> Option<WorkflowRun> {
        let guard = self.runs.read().await;
        let entry = guard.get(id)?;
        let run = entry.lock().await;
        Some(run.clone())
    }

    /// Apply a pure transition to a run (e.g. `|r| next_after_gate1(r, decision)`).
    pub async fn update(&self, id: &str, f: impl FnOnce(&mut WorkflowRun)) -> Option<WorkflowRun> {
        let guard = self.runs.read().await;
        let entry = guard.get(id)?;
        let mut run = entry.lock().await;
        f(&mut run);
        Some(run.clone())
    }

    pub async fn list(&self) -> Vec<WorkflowRun> {
        // Snapshot the handles, then release the read guard before locking each run,
        // so we never hold a read guard across an await.
        let handles: Vec<Arc<Mutex<WorkflowRun>>> = {
            let guard = self.runs.read().await;
            guard.values().cloned().collect()
        };
        let mut out = Vec::with_capacity(handles.len());
        for h in handles {
            let run = h.lock().await;
            out.push(run.clone());
        }
        out.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        out
    }

    /// Append an approval to the (in-memory) ledger.
    pub async fn record_approval(&self, run_id: &str, record: ApprovalRecord) {
        let mut ledger = self.ledger.lock().await;
        ledger.entry(run_id.to_string()).or_default().push(record);
    }

    pub async fn approvals(&self, run_id: &str) -> Vec<ApprovalRecord> {
        let ledger = self.ledger.lock().await;
        ledger.get(run_id).cloned().unwrap_or_default()
    }

    /// Run + its approval ledger, for API responses.
    pub async fn view(&self, id: &str) -> Option<RunView> {
        let run = self.get(id).await?;
        let approvals = self.approvals(id).await;
        Some(RunView { run, approvals })
    }
}

/// Outcome of a guarded gate decision.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DecisionOutcome {
    /// The transition was applied; the caller must record it in the ledger.
    Applied,
    /// Identical decision re-posted while the run is still decidable in this phase:
    /// no state change, no second ledger record (idempotent replay).
    AlreadyApplied,
}

/// Why a gate decision was refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum DecisionError {
    /// The run is terminal (`ClosedDone`/`ClosedCancelled`); its history is sealed.
    RunClosed,
    /// The gate is not decidable in the run's current phase (e.g. Gate 3 while the
    /// run is still in PH01) — including re-decisions after a phase-moving approval.
    OutOfPhase,
}

impl DecisionError {
    /// Stable machine-readable code for HTTP error bodies.
    pub fn code(&self) -> &'static str {
        match self {
            DecisionError::RunClosed => "run_closed",
            DecisionError::OutOfPhase => "out_of_phase",
        }
    }
}

/// Phases in which each delivery gate may be decided (the chart's `Gate*_Norm`
/// validate-before-route, as data). `None` = not phase-gated yet (Shell/Emergency/
/// Change belong to later slices). Note Gate 3 admits PH04 until the PH04 runner
/// (P0-4) automates the PH04→PH05 hand-off; then it narrows to PH05.
const GATE1_PHASES: &[Phase] = &[Phase::Ph01, Phase::Ph02];
const GATE2_PHASES: &[Phase] = &[Phase::Ph03];
const GATE3_PHASES: &[Phase] = &[Phase::Ph04, Phase::Ph05];

pub fn gate_allowed_phases(gate: GateId) -> Option<&'static [Phase]> {
    match gate {
        GateId::Gate1 => Some(GATE1_PHASES),
        GateId::Gate2 => Some(GATE2_PHASES),
        GateId::Gate3 => Some(GATE3_PHASES),
        _ => None,
    }
}

impl WorkflowRun {
    /// The recorded decision for a delivery gate (None for non-delivery gates).
    pub fn gate_decision(&self, gate: GateId) -> Option<GateDecision> {
        match gate {
            GateId::Gate1 => self.gate1,
            GateId::Gate2 => self.gate2,
            GateId::Gate3 => self.gate3,
            _ => None,
        }
    }
}

/// Apply a gate decision to a run via the matching pure router — **guarded** (P0-3
/// sim of LangGraph `interrupt()` → `ApprovalLedger` → resume). This is the only
/// sanctioned entry point for decisions; routers `next_after_gate1/2/3` stay pure and
/// unconditional, while the legality rules live here:
///
/// 1. terminal runs are sealed history (no further decisions);
/// 2. the gate must be decidable in the run's current phase — this alone makes
///    out-of-order decisions impossible and seals a gate after a phase-moving
///    approval, while still allowing the chart's REVISE loop (REVISE sends the run
///    back into the gate's allowed phase, so the gate can be re-decided);
/// 3. an identical re-post while still decidable is an idempotent no-op, never a
///    second transition or a duplicate ledger record.
pub fn apply_gate_decision(
    run: &mut WorkflowRun,
    gate: GateId,
    decision: GateDecision,
) -> Result<DecisionOutcome, DecisionError> {
    if matches!(run.status, RunStatus::ClosedDone | RunStatus::ClosedCancelled) {
        return Err(DecisionError::RunClosed);
    }
    if let Some(allowed) = gate_allowed_phases(gate) {
        if !allowed.contains(&run.phase) {
            return Err(DecisionError::OutOfPhase);
        }
    }
    if run.gate_decision(gate) == Some(decision) {
        return Ok(DecisionOutcome::AlreadyApplied);
    }
    match gate {
        GateId::Gate1 => next_after_gate1(run, decision),
        GateId::Gate2 => next_after_gate2(run, decision),
        GateId::Gate3 => next_after_gate3(run, decision),
        _ => {}
    }
    Ok(DecisionOutcome::Applied)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gate1_approve_moves_to_ph03() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        next_after_gate1(&mut run, GateDecision::Approve);
        assert_eq!(run.phase, Phase::Ph03);
        assert_eq!(run.status, RunStatus::Running);
        assert_eq!(run.gate1, Some(GateDecision::Approve));
    }

    #[test]
    fn gate1_reject_closes_cancelled() {
        let mut run = WorkflowRun::new(DeliveryIntent::BugFix);
        next_after_gate1(&mut run, GateDecision::Reject);
        assert_eq!(run.status, RunStatus::ClosedCancelled);
    }

    #[test]
    fn gate1_hold_pauses() {
        let mut run = WorkflowRun::new(DeliveryIntent::Enhancement);
        next_after_gate1(&mut run, GateDecision::Hold);
        assert_eq!(run.status, RunStatus::OnHold);
    }

    #[test]
    fn gate2_approve_seals_and_enters_ph04() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        run.test_suite_sha256 = Some("abc123".to_string());
        next_after_gate2(&mut run, GateDecision::Approve);
        assert_eq!(run.phase, Phase::Ph04);
        assert_eq!(run.seal_status, SealStatus::Sealed);
        assert_eq!(run.status, RunStatus::Running);
    }

    #[test]
    fn gate2_revise_returns_to_ph03() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        next_after_gate2(&mut run, GateDecision::Revise);
        assert_eq!(run.phase, Phase::Ph03);
    }

    #[test]
    fn gate3_approve_closes_done() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        next_after_gate3(&mut run, GateDecision::Approve);
        assert_eq!(run.status, RunStatus::ClosedDone);
    }

    #[test]
    fn gate3_revise_returns_to_ph05() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        next_after_gate3(&mut run, GateDecision::Revise);
        assert_eq!(run.phase, Phase::Ph05);
    }

    #[test]
    fn breaker_counter_increments() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        assert_eq!(run.bump_breaker("code"), 1);
        assert_eq!(run.bump_breaker("code"), 2);
        assert_eq!(run.bump_breaker("qa"), 1);
    }

    #[tokio::test]
    async fn run_store_persists_and_updates() {
        let store = RunStore::new();
        let run = store.create(DeliveryIntent::New).await;
        let id = run.id.clone();
        store
            .update(&id, |r| next_after_gate1(r, GateDecision::Approve))
            .await;
        let updated = store.get(&id).await.unwrap();
        assert_eq!(updated.phase, Phase::Ph03);
    }

    // -- guarded apply_gate_decision (P0-2: Gate*_Norm validate-before-route) ----

    #[test]
    fn out_of_order_decisions_are_rejected() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        assert_eq!(run.phase, Phase::Ph01);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate3, GateDecision::Approve), Err(DecisionError::OutOfPhase));
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate2, GateDecision::Approve), Err(DecisionError::OutOfPhase));
        // nothing mutated
        assert_eq!(run.phase, Phase::Ph01);
        assert_eq!(run.gate3, None);
    }

    #[test]
    fn approval_seals_its_gate_against_reposting() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Approve), Ok(DecisionOutcome::Applied));
        assert_eq!(run.phase, Phase::Ph03);
        // gate1 moved the run out of PH01/PH02 → re-approval is out of phase
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Approve), Err(DecisionError::OutOfPhase));
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Reject), Err(DecisionError::OutOfPhase));
    }

    #[test]
    fn revise_loop_allows_re_decision() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Revise), Ok(DecisionOutcome::Applied));
        assert_eq!(run.phase, Phase::Ph02);
        // back inside gate1's allowed phases → the sponsor can now approve
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Approve), Ok(DecisionOutcome::Applied));
        assert_eq!(run.phase, Phase::Ph03);
    }

    #[test]
    fn duplicate_identical_repost_is_idempotent_noop() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Hold), Ok(DecisionOutcome::Applied));
        let snapshot = run.clone();
        // same decision while the gate is still decidable → no-op, no second record
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Hold), Ok(DecisionOutcome::AlreadyApplied));
        assert_eq!(run, snapshot);
    }

    #[test]
    fn terminal_runs_are_sealed() {
        let mut run = WorkflowRun::new(DeliveryIntent::BugFix);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Reject), Ok(DecisionOutcome::Applied));
        assert_eq!(run.status, RunStatus::ClosedCancelled);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Approve), Err(DecisionError::RunClosed));
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate2, GateDecision::Hold), Err(DecisionError::RunClosed));
    }

    #[test]
    fn full_governed_path_is_drivable_through_the_guard() {
        let mut run = WorkflowRun::new(DeliveryIntent::New);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate1, GateDecision::Approve), Ok(DecisionOutcome::Applied));
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate2, GateDecision::Approve), Ok(DecisionOutcome::Applied));
        assert_eq!(run.seal_status, SealStatus::Sealed);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate3, GateDecision::Revise), Ok(DecisionOutcome::Applied));
        assert_eq!(run.phase, Phase::Ph05);
        assert_eq!(apply_gate_decision(&mut run, GateId::Gate3, GateDecision::Approve), Ok(DecisionOutcome::Applied));
        assert_eq!(run.status, RunStatus::ClosedDone);
    }
}
