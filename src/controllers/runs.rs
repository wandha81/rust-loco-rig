//! HTTP surface for the RIMORA workflow simulation (P0-2 / P0-3 + thin delivery, P1-1).
//!
//! Controllers only parse/validate transport inputs, invoke the application use case
//! (`services::gates::submit_decision`), and map results/errors — no orchestration
//! lives here. All decision rules (tenant scoping, RBAC, gate legality, idempotency,
//! ledger records) are enforced inside the use case, which future adapters (Rig
//! tools, workers) must also go through.
//!
//! Tenancy: the `X-Tenant` header carries the simulated tenant; requests without it
//! belong to the default `public` tenant. Cross-tenant reads return 404 (not 403) so
//! run ids are not leaked across tenants.
//!
//! Authorization: the acting role is a **transport claim in the `X-Role` header** —
//! never taken from the request body — parsed into a typed `policy::Role` and checked
//! by the `Authorizer` inside the use case. Denials return stable reason codes
//! (`403`); illegal transitions return `409` (`out_of_phase` / `run_closed`);
//! duplicate decisions are idempotent no-ops.

use axum::{
    extract::Path,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use loco_rs::prelude::{get, post, Routes, SharedStore};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::services::{
    gates::{self, DecisionContext, DecisionFailure},
    ledger::{Ledger, LedgerRecord},
    policy::parse_role,
    tenancy::TenantRunIndex,
    workflow::{DeliveryIntent, GateDecision, GateId, RunStore, WorkflowRun},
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

fn header_value(headers: &HeaderMap, name: &str) -> Option<String> {
    headers
        .get(name)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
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
    /// Display name of the approver (identity/authorization comes from headers).
    #[serde(default)]
    approver: String,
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

fn forbidden(code: &str, msg: impl Into<String>) -> Response {
    (
        StatusCode::FORBIDDEN,
        Json(json!({ "error": msg.into(), "code": code })),
    )
        .into_response()
}

fn conflict(code: &str, msg: impl Into<String>) -> Response {
    (
        StatusCode::CONFLICT,
        Json(json!({ "error": msg.into(), "code": code })),
    )
        .into_response()
}

async fn create_run(
    SharedStore(store): SharedStore<RunStore>,
    SharedStore(tenants): SharedStore<TenantRunIndex>,
    headers: HeaderMap,
    Json(body): Json<CreateRunRequest>,
) -> Json<WorkflowRun> {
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
) -> Json<Vec<WorkflowRun>> {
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
    SharedStore(authorizer): SharedStore<crate::services::policy::Authorizer>,
    headers: HeaderMap,
    Path(id): Path<String>,
    Json(body): Json<DecisionRequest>,
) -> Response {
    // --- transport parsing only (the use case owns every rule) ---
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
    let Some(role_header) = header_value(&headers, "x-role") else {
        return forbidden("role_not_permitted", "missing X-Role header");
    };
    let Some(role) = parse_role(&role_header) else {
        return forbidden("role_not_permitted", "unknown X-Role header value");
    };
    let actor = header_value(&headers, "x-actor").unwrap_or_else(|| {
        if body.approver.is_empty() { "unknown".to_string() } else { body.approver.clone() }
    });

    let ctx = DecisionContext {
        tenant_id: tenant_from(&headers),
        actor,
        role,
        role_label: role_header,
    };

    match gates::submit_decision(
        &tenants, &store, &ledger, &authorizer, &ctx, &id, gate, decision,
    )
    .await
    {
        Ok(_) => {}
        Err(DecisionFailure::NotFound) => return not_found("Run not found"),
        Err(DecisionFailure::NotPermitted { code }) => {
            return forbidden(code, "this role may not decide gates");
        }
        Err(DecisionFailure::Illegal { code }) => {
            return conflict(
                code,
                if code == "run_closed" {
                    "this run is terminal; its decision history is sealed"
                } else {
                    "this gate is not decidable in the run's current phase"
                },
            );
        }
    }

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
