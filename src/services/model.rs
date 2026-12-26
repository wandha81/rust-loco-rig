//! Offline simulation provider (P0-1): a scripted, deterministic `ChatModel` so the
//! whole PH01→PH05 demo runs in CI with **no network and no LLM**, including failure
//! injection (gate rejection, tampering, flaky tests, breaker trips).
//!
//! Port purity (hexagonal rule): this module defines the provider-neutral completion
//! port **and its own message value object** (`Turn`). No `rig`, `loco`, or HTTP type
//! may appear here — adapters translate `Turn` to/from provider SDK types at the edge
//! (e.g. a future Rig-backed adapter maps `Turn ↔ rig::completion::Message`).

use std::collections::HashMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

// ---------------------------------------------------------------------------
// Domain failure taxonomy (the port's error contract — P1-2)
// ---------------------------------------------------------------------------

/// Domain-owned failure taxonomy for the completion port: deterministic,
/// transient, and contract failures are distinguishable without parsing strings.
/// The Rig adapter maps its SDK errors into this type at the edge (`ai.rs`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[allow(dead_code)] // variants/methods are taken up by adapters as they land
pub enum ModelError {
    /// No provider is configured (setup problem, not a run failure).
    NotConfigured { message: String },
    /// Transient I/O / provider trouble; `retryable` feeds the breaker counters.
    Transient { kind: String, retryable: bool, message: String },
    /// The provider answered but violated the output contract.
    InvalidOutput { why: String },
    /// The request exceeded the model's context window.
    ContextWindowExceeded { limit_tokens: u64 },
}

#[allow(dead_code)]
impl ModelError {
    /// Stable machine-readable reason code.
    pub fn code(&self) -> &'static str {
        match self {
            ModelError::NotConfigured { .. } => "model_not_configured",
            ModelError::Transient { .. } => "model_transient",
            ModelError::InvalidOutput { .. } => "model_invalid_output",
            ModelError::ContextWindowExceeded { .. } => "model_context_window",
        }
    }

    /// Whether the caller should retry (drives the workflow breaker counters).
    pub fn retryable(&self) -> bool {
        matches!(self, ModelError::Transient { retryable: true, .. })
    }
}

// ---------------------------------------------------------------------------
// Domain message type (the port's contract — not any SDK's)
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TurnRole {
    User,
    Assistant,
    System,
}

/// One conversation turn in the provider-neutral history. Domain-owned so that
/// `ChatModel` implementors never need a provider SDK type.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Turn {
    pub role: TurnRole,
    pub content: String,
}

impl Turn {
    pub fn user(content: impl Into<String>) -> Self {
        Self { role: TurnRole::User, content: content.into() }
    }

    pub fn assistant(content: impl Into<String>) -> Self {
        Self { role: TurnRole::Assistant, content: content.into() }
    }

    pub fn system(content: impl Into<String>) -> Self {
        Self { role: TurnRole::System, content: content.into() }
    }
}

// ---------------------------------------------------------------------------
// Scenario scripts
// ---------------------------------------------------------------------------

/// A scripted scenario: named steps keyed by `@role:` prefix in the prompt.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Scenario {
    pub name: String,
    pub default_response: String,
    pub steps: Vec<ScriptedStep>,
}

/// One scripted step: the first matching step (by role, then phase) that has
/// `fail_times == 0` remaining produces `response`; steps with remaining failures
/// first produce `fail_with` (or a generic transient error) `fail_times` times.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScriptedStep {
    pub role: String,
    pub phase: Option<String>,
    pub response: String,
    /// Number of calls that fail before this step succeeds (failure injection).
    pub fail_times: u8,
    pub fail_with: Option<String>,
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
}

#[derive(Clone, Debug)]
pub struct CompletionResult {
    pub text: String,
    pub usage: TokenUsage,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct TokenUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
}

// ---------------------------------------------------------------------------
// The port
// ---------------------------------------------------------------------------

/// Provider-neutral completion interface. Both the real Rig-backed agents and the
/// offline `FakeModel` implement this; the contract uses only domain types
/// (`Turn` in, `CompletionResult`/`ModelError` out).
#[async_trait]
pub trait ChatModel: Send + Sync {
    async fn complete(
        &self,
        prompt: String,
        history: Vec<Turn>,
    ) -> Result<CompletionResult, ModelError>;
}

// ---------------------------------------------------------------------------
// FakeModel
// ---------------------------------------------------------------------------

/// Deterministic offline model. Prompts prefixed `@role:NAME` select the scripted
/// step; `fail_times` injects N failures before the step succeeds.
pub struct FakeModel {
    scenario: Scenario,
    fail_counters: Mutex<HashMap<String, u8>>,
}

impl FakeModel {
    pub fn new(scenario: Scenario) -> Self {
        Self { scenario, fail_counters: Mutex::new(HashMap::new()) }
    }

    /// PH01→Gate1 approve → PH03 → Gate2 approve (seal) → PH04 → Gate3 → closed.
    pub fn happy_path() -> Self {
        Self::new(Scenario {
            name: "happy_path".to_string(),
            default_response: "ok".to_string(),
            steps: vec![
                step("Sponsor", "ph01", "CHARTER: feasibility confirmed; budget approved.", 12, 30),
                step("DesignLead", "ph03", "DESIGN: modules, interfaces, and RTM drafted.", 40, 60),
                step("TddSpecAuthor", "ph03", "TDD CONTRACT: sealed tests drafted; sha256 attached.", 20, 25),
                step("OntologyBinder", "ph03", "ONTOLOGY: entities bound to the v1 registry.", 15, 20),
                step("Coder", "ph04", "PATCH: implementation against the red suite.", 50, 80),
                step("QaLead", "ph05", "QA: sealed suite green in a fresh copy; 0 defects open.", 25, 40),
            ],
        })
    }

    /// Gate 2 rejects the design contract — run goes back to PH03.
    pub fn gate2_rejects() -> Self {
        Self::new(Scenario {
            name: "gate2_rejects".to_string(),
            default_response: "ok".to_string(),
            steps: vec![
                step("Sponsor", "ph01", "CHARTER: approved.", 10, 20),
                step("DesignLead", "ph03", "DESIGN: v1 — missing failure-mode analysis.", 30, 50),
            ],
        })
    }

    /// The coder attempts to edit a sealed test file (TamperGuard scenario).
    pub fn coder_tampers_tests() -> Self {
        let mut s = Self::happy_path();
        s.scenario.name = "coder_tampers_tests".to_string();
        for step in &mut s.scenario.steps {
            if step.role == "Coder" {
                step.response = "PATCH: also relaxes the sealed test to force green.".to_string();
            }
        }
        s
    }

    /// QA flake: the suite fails N times before going green (DefectBreaker scenario).
    pub fn qa_flake() -> Self {
        let mut s = Self::happy_path();
        s.scenario.name = "qa_flake".to_string();
        for step in &mut s.scenario.steps {
            if step.role == "QaLead" {
                step.fail_times = 2;
                step.fail_with = Some("FLAKE: harness timeout, not a product defect.".to_string());
            }
        }
        s
    }
}

fn step(role: &str, phase: &str, response: &str, pt: u64, ct: u64) -> ScriptedStep {
    ScriptedStep {
        role: role.to_string(),
        phase: Some(phase.to_string()),
        response: response.to_string(),
        fail_times: 0,
        fail_with: None,
        prompt_tokens: pt,
        completion_tokens: ct,
    }
}

fn extract_role(prompt: &str) -> Option<String> {
    let rest = prompt.strip_prefix("@role:")?;
    let name = rest.split(|c: char| c.is_whitespace() || c == '\n').next()?;
    if name.is_empty() { None } else { Some(name.to_string()) }
}

#[async_trait]
impl ChatModel for FakeModel {
    async fn complete(
        &self,
        prompt: String,
        _history: Vec<Turn>,
    ) -> Result<CompletionResult, ModelError> {
        let role = extract_role(&prompt);
        let mut counters = self.fail_counters.lock().await;
        for s in &self.scenario.steps {
            if role.as_deref() != Some(s.role.as_str()) {
                continue;
            }
            if let Some(phase) = &s.phase {
                if !prompt.to_ascii_lowercase().contains(&phase.to_ascii_lowercase()) {
                    continue;
                }
            }
            let counter = counters.entry(format!("{}:{}", s.role, s.phase.clone().unwrap_or_default())).or_insert(0);
            if *counter < s.fail_times {
                *counter += 1;
                return Err(ModelError::Transient {
                    kind: "injected".to_string(),
                    retryable: true,
                    message: s
                        .fail_with
                        .clone()
                        .unwrap_or_else(|| "injected transient failure".to_string()),
                });
            }
            return Ok(CompletionResult {
                text: s.response.clone(),
                usage: TokenUsage { prompt_tokens: s.prompt_tokens, completion_tokens: s.completion_tokens },
            });
        }
        Ok(CompletionResult {
            text: self.scenario.default_response.clone(),
            usage: TokenUsage::default(),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn happy_path_returns_scripted_text_and_usage() {
        let m = FakeModel::happy_path();
        let r = m
            .complete("@role:Coder ph04 implement the patch".to_string(), vec![Turn::user("hi")])
            .await
            .unwrap();
        assert!(r.text.starts_with("PATCH:"));
        assert_eq!(r.usage.prompt_tokens, 50);
    }

    #[tokio::test]
    async fn unknown_role_uses_default_reply() {
        let m = FakeModel::happy_path();
        let r = m.complete("no role prefix".to_string(), vec![]).await.unwrap();
        assert_eq!(r.text, "ok");
        assert_eq!(r.usage, TokenUsage::default());
    }

    #[tokio::test]
    async fn fail_times_injects_failures_then_succeeds() {
        let m = FakeModel::qa_flake();
        let p = "@role:QaLead ph05 run the sealed suite".to_string();
        let e1 = m.complete(p.clone(), vec![]).await.unwrap_err();
        let e2 = m.complete(p.clone(), vec![]).await.unwrap_err();
        assert!(matches!(e1, ModelError::Transient { ref message, .. } if message.contains("FLAKE")));
        assert!(matches!(e2, ModelError::Transient { retryable: true, .. }));
        assert_eq!(e1.code(), "model_transient");
        assert!(e1.retryable());
        let ok = m.complete(p, vec![Turn::assistant("prior")]).await.unwrap();
        assert!(ok.text.starts_with("QA:"));
    }
}
