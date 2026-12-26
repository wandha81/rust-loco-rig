//! HTTP surface for the RIMORA workflow simulation (P0-2 / P0-3 + tenancy + ledger).
//!
//! Exposes runs as first-class resources so the mermaid chart's control flow can be
//! driven through API calls: create a run, then advance it through gates by posting
//! decisions. Each decision mutates the run via the pure routers in `services/workflow`
//! and appends to the hash-chained approval ledger (W1).
//!
//! Tenancy: the `X-Tenant` / `X-Actor` / `X-Role` headers carry the simulated identity;
//! requests without `X-Tenant` belong to the default `public` tenant. Cross-tenant reads
//! return 404 (not 403) so run ids are not leaked across tenants.

use axum::{
    extract::Path,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::Utc;
use loco_rs::prelude::{get, post, Routes, SharedStore};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::services::{
    ledger::{Ledger, LedgerRecord},
    tenancy::TenantRunIndex,
    workflow::{self, ApprovalRecord, DeliveryIntent, GateDecision, GateId, RunStore},
};

const DEFAULT_TENANT: &str = "public";

fn tenant_from(headers: &HeaderMap) -> String {
    headers
        .get("x-tenant")
        .and_then(|v| v.to_str().ok())
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_TENANT)
        .to_string()
}

#[derive(Deserialize)]
pub struct CreateRunRequest {
    #[serde(default)]
    delivery_intent: String,
}

#[derive(Deserialize)]
pub struct DecisionRequest {
    gate: String,
    decision: String,
    #[serde(default)]
    approver: String,
    #[serde(default)]
    role: String,
}

#[derive(Serialize)]
pub struct LedgerView {
    pub records: Vec<LedgerRecord>,
    /// `true` iff the whole ledger hash chain still verifies (tamper indicator).
    pub chain_valid: bool,
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/api/runs", get(list_runs).post(create_run))
        .add("/api/runs/{id}", get(get_run))
        .add("/api/runs/{id}/decisions", post(decide))
        .add("/api/runs/{id}/ledger", get(get_ledger))
}

fn bad_request(msg: impl Into<String>) -> Response {
    (
        StatusCode::BAD_REQUEST,
        Json(json!({ "error": msg.into() })),
    )
        .into_response()
}

fn not_found(msg: impl Into<String>) -> Response {
    (
        StatusCode::NOT_FOUND,
        Json(json!({ "error": msg.into() })),
    )
        .into_response()
}

async fn create_run(
    SharedStore(store): SharedStore<RunStore>,
    SharedStore(tenants): SharedStore<TenantRunIndex>,
    headers: HeaderMap,
    Json(body): Json<CreateRunRequest>,
) -> Json<workflow::WorkflowRun> {
    let intent = match body.delivery_intent.to_ascii_lowercase().as_str() {
        "enhancement" => DeliveryIntent::Enhancement,
        "bugfix" | "bug_fix" => DeliveryIntent::BugFix,
        _ => DeliveryIntent::New,
    };
    let run = store.create(intent).await;
    tenants.register(&tenant_from(&headers), &run.id);
    Json(run)
}

async fn list_runs(
    SharedStore(store): SharedStore<RunStore>,
    SharedStore(tenants): SharedStore<TenantRunIndex>,
    headers: HeaderMap,
) -> Json<Vec<workflow::WorkflowRun>> {
    let tenant = tenant_from(&headers);
    let mut runs = Vec::new();
    for id in tenants.runs_for(&tenant) {
        if let Some(run) = store.get(&id).await {
            runs.push(run);
        }
    }
    runs.sort_by(|a, b| b.created_at.cmp(&a.created_at));
    Json(runs)
}

async fn get_run(
    SharedStore(store): SharedStore<RunStore>,
    SharedStore(tenants): SharedStore<TenantRunIndex>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let tenant = tenant_from(&headers);
    if !tenants.can_read(&tenant, &id) {
        return not_found("Run not found");
    }
    match store.view(&id).await {
        Some(view) => Json(view).into_response(),
        None => not_found("Run not found"),
    }
}

async fn decide(
    SharedStore(store): SharedStore<RunStore>,
    SharedStore(tenants): SharedStore<TenantRunIndex>,
    SharedStore(ledger): SharedStore<Ledger>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<DecisionRequest>,
) -> Response {
    let tenant = tenant_from(&headers);
    if !tenants.can_read(&tenant, &id) {
        return not_found("Run not found");
    }
    let gate = match body.gate.to_ascii_lowercase().as_str() {
        "gate1" => GateId::Gate1,
        "gate2" => GateId::Gate2,
        "gate3" => GateId::Gate3,
        other => return bad_request(format!("unknown gate '{other}'")),
    };
    let decision = match body.decision.to_ascii_lowercase().as_str() {
        "approve" => GateDecision::Approve,
        "revise" => GateDecision::Revise,
        "hold" => GateDecision::Hold,
        "reject" => GateDecision::Reject,
        other => return bad_request(format!("unknown decision '{other}'")),
    };

    let ont_version = store.get(&id).await.map(|r| r.ont_version);
    let updated = store
        .update(&id, |run| workflow::apply_gate_decision(run, gate, decision))
        .await;
    if updated.is_none() {
        return not_found("Run not found");
    }

    store
        .record_approval(
            &id,
            ApprovalRecord {
                gate: body.gate.clone(),
                approver: body.approver.clone(),
                role: body.role.clone(),
                decision: body.decision.clone(),
                created_at: Utc::now(),
            },
        )
        .await;

    // W1: every gate decision is recorded with approver, role, ont version, and the
    // hash chain makes the record tamper-evident. (Artifact seal wired in P0-4.)
    ledger.append(
        &tenant,
        &id,
        gate,
        &body.approver,
        &body.role,
        decision,
        None,
        ont_version.as_deref().unwrap_or("unknown"),
    );

    match store.view(&id).await {
        Some(view) => Json(view).into_response(),
        None => not_found("Run not found"),
    }
}

async fn get_ledger(
    SharedStore(ledger): SharedStore<Ledger>,
    SharedStore(tenants): SharedStore<TenantRunIndex>,
    headers: HeaderMap,
    Path(id): Path<String>,
) -> Response {
    let tenant = tenant_from(&headers);
    if !tenants.can_read(&tenant, &id) {
        return not_found("Run not found");
    }
    let records = ledger.records_for(&tenant, &id);
    // The chain is global; a boolean is all we expose about other tenants' records.
    let chain_valid = ledger.verify();
    Json(LedgerView {
        records,
        chain_valid,
    })
    .into_response()
}
