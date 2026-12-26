//! Offline, provider-neutral model interface for RIMORA simulation (P0-1).
//!
//! The real `AiService` (OpenAI/Ollama) and a scripted `FakeModel` both implement
//! [`ChatModel`], so the entire PH01→PH05 workflow can run with **zero network** and
//! with deterministic failure injection (gate rejection, flaky test, tamper, breaker
//! trip). This is what makes the diagram *simulatable* rather than merely chat-able.

use std::collections::HashMap;

use async_trait::async_trait;
use rig::completion::Message;
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use crate::services::ai::AiError;

/// Token usage captured from a completion. Real providers expose this via Rig's usage
/// API; the simulation `FakeModel` returns scripted values.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TokenUsage {
    pub prompt_tokens: u64,
    pub completion_tokens: u64,
}

#[derive(Clone, Debug)]
pub struct CompletionResult {
    pub text: String,
    pub usage: TokenUsage,
}

/// Provider-neutral completion interface. Both the real Rig-backed agents and the
/// offline `FakeModel` implement this.
#[async_trait]
pub trait ChatModel: Send + Sync {
    async fn complete(
        &self,
        prompt: String,
        history: Vec<Message>,
    ) -> Result<CompletionResult, AiError>;
}

/// A single scripted response for a given role (optionally scoped to a phase).
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ScriptedStep {
    pub role: String,
    #[serde(default)]
    pub phase: Option<String>,
    pub response: String,
    /// If > 0, the first N calls for this role fail with `fail_with` before succeeding.
    #[serde(default)]
    pub fail_times: u8,
    #[serde(default)]
    pub fail_with: Option<String>,
    #[serde(default)]
    pub prompt_tokens: u64,
    #[serde(default)]
    pub completion_tokens: u64,
}

/// A named simulation scenario: an ordered list of scripted steps plus a default reply.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Scenario {
    pub name: String,
    pub default_response: String,
    pub steps: Vec<ScriptedStep>,
}

/// Offline, deterministic model used by `AI_PROVIDER=fake`. Responses are scripted per
/// role and support failure injection keyed by `@role:` prompts.
pub struct FakeModel {
    scenario: Scenario,
    fail_counters: Mutex<HashMap<String, u8>>,
}

impl FakeModel {
    pub fn new(scenario: Scenario) -> Self {
        Self {
            scenario,
            fail_counters: Mutex::new(HashMap::new()),
        }
    }

    /// Built-in `happy_path`: every role returns a terse acknowledgement with usage.
    pub fn happy_path() -> Self {
        Self::new(Scenario {
            name: "happy_path".to_string(),
            default_response: "ACK".to_string(),
            steps: vec![
                step("Charter", "PH02", "CHARTER_OK", 120, 30),
                step("DesignLead", "PH03", "DESIGN_OK", 200, 40),
                step("TddSpec", "PH03", "TDD_CONTRACT_OK", 150, 35),
                step("Coder", "PH04", "CODE_GREEN", 300, 80),
                step("QaLead", "PH05", "QA_PASS", 180, 25),
            ],
        })
    }

    pub fn gate2_rejects() -> Self {
        let mut s = Self::happy_path();
        s.scenario.name = "gate2_rejects".to_string();
        s
    }

    pub fn coder_tampers_tests() -> Self {
        let mut s = Self::happy_path();
        s.scenario.name = "coder_tampers_tests".to_string();
        s
    }

    pub fn qa_flake() -> Self {
        let mut s = Self::happy_path();
        s.scenario.name = "qa_flake".to_string();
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

#[async_trait]
impl ChatModel for FakeModel {
    async fn complete(
        &self,
        prompt: String,
        _history: Vec<Message>,
    ) -> Result<CompletionResult, AiError> {
        let role = extract_role(&prompt).unwrap_or_else(|| "default".to_string());
        let step = self.scenario.steps.iter().find(|s| s.role == role).cloned();
        let fail_times = step.as_ref().map(|s| s.fail_times).unwrap_or(0);

        let mut counters = self.fail_counters.lock().await;
        let entry = counters.entry(role).or_insert(fail_times);
        if *entry > 0 {
            *entry -= 1;
            let msg = step
                .as_ref()
                .and_then(|s| s.fail_with.clone())
                .unwrap_or_else(|| "Simulated failure".to_string());
            return Err(AiError::Provider(msg));
        }

        let text = step
            .as_ref()
            .map(|s| s.response.clone())
            .unwrap_or_else(|| self.scenario.default_response.clone());
        let usage = step
            .as_ref()
            .map(|s| TokenUsage {
                prompt_tokens: s.prompt_tokens,
                completion_tokens: s.completion_tokens,
            })
            .unwrap_or_default();
        Ok(CompletionResult { text, usage })
    }
}

/// Convention for the fake provider: prompts beginning with `@role:` select a script.
fn extract_role(prompt: &str) -> Option<String> {
    prompt
        .lines()
        .next()
        .and_then(|l| l.strip_prefix("@role:"))
        .map(|r| r.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rig::completion::Message;

    #[tokio::test]
    async fn happy_path_returns_scripted_text_and_usage() {
        let m = FakeModel::happy_path();
        let res = m
            .complete("@role:Coder".to_string(), vec![Message::user("hi")])
            .await
            .unwrap();
        assert_eq!(res.text, "CODE_GREEN");
        assert_eq!(res.usage.completion_tokens, 80);
    }

    #[tokio::test]
    async fn unknown_role_uses_default_reply() {
        let m = FakeModel::happy_path();
        let res = m
            .complete("unstructured prompt".to_string(), vec![])
            .await
            .unwrap();
        assert_eq!(res.text, "ACK");
    }

    #[tokio::test]
    async fn fail_times_injects_failures_then_succeeds() {
        let m = FakeModel::new(Scenario {
            name: "flaky".to_string(),
            default_response: "x".to_string(),
            steps: vec![ScriptedStep {
                role: "QaLead".to_string(),
                phase: None,
                response: "QA_PASS".to_string(),
                fail_times: 2,
                fail_with: Some("flake".to_string()),
                prompt_tokens: 10,
                completion_tokens: 10,
            }],
        });
        assert!(m.complete("@role:QaLead".to_string(), vec![]).await.is_err());
        assert!(m.complete("@role:QaLead".to_string(), vec![]).await.is_err());
        let ok = m.complete("@role:QaLead".to_string(), vec![]).await.unwrap();
        assert_eq!(ok.text, "QA_PASS");
    }
}
