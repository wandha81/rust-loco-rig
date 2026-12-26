use std::env;

use crate::services::model::ModelError;

use rig::{
    agent::Agent,
    client::Nothing,
    completion::{Chat, Message},
    prelude::CompletionClient,
    providers::{ollama, openai},
};
use serde::Serialize;

const DEFAULT_SYSTEM_PROMPT: &str = "You are a helpful assistant inside a Rust Loco and Rig chat application. Be clear, practical, and honest about uncertainty.";

#[derive(Clone)]
enum AiAgent {
    OpenAi(Agent<openai::CompletionModel>),
    Ollama(Agent<ollama::CompletionModel>),
}

impl AiAgent {
    async fn chat(&self, prompt: String, history: Vec<Message>) -> Result<String, String> {
        let result = match self {
            Self::OpenAi(agent) => agent.chat(Message::user(prompt), history).await,
            Self::Ollama(agent) => agent.chat(Message::user(prompt), history).await,
        };
        result.map_err(|error| error.to_string())
    }
}

#[derive(Clone)]
pub struct AiService {
    provider: String,
    model: String,
    agent: Option<AiAgent>,
    setup_message: Option<String>,
}

#[derive(Debug)]
pub enum AiError {
    Unconfigured(String),
    Provider(String),
}

/// Adapter-side mapping (P1-2): the delivery/legacy chat error becomes the
/// domain-owned port error here, at the edge — the port itself never depends on
/// this module.
impl From<AiError> for ModelError {
    fn from(value: AiError) -> Self {
        match value {
            AiError::Unconfigured(message) => ModelError::NotConfigured { message },
            AiError::Provider(message) => ModelError::Transient {
                kind: "provider".to_string(),
                retryable: true,
                message,
            },
        }
    }
}

#[derive(Serialize)]
pub struct AiStatus {
    pub provider: String,
    pub model: String,
    pub configured: bool,
    pub setup_message: Option<String>,
}

impl AiService {
    pub fn from_env() -> Self {
        let provider = env::var("AI_PROVIDER")
            .unwrap_or_else(|_| "openai".to_string())
            .to_ascii_lowercase();
        let model = env::var("AI_MODEL").unwrap_or_else(|_| match provider.as_str() {
            "ollama" => "llama3.2".to_string(),
            _ => "gpt-4o-mini".to_string(),
        });
        let system_prompt =
            env::var("AI_SYSTEM_PROMPT").unwrap_or_else(|_| DEFAULT_SYSTEM_PROMPT.to_string());

        let (agent, setup_message) = match provider.as_str() {
            "openai" => match openai_agent(&model, &system_prompt) {
                Ok(agent) => (Some(agent), None),
                Err(message) => (None, Some(message)),
            },
            "ollama" => match ollama_agent(&model, &system_prompt) {
                Ok(agent) => (Some(agent), None),
                Err(message) => (None, Some(message)),
            },
            _ => (
                None,
                Some(format!(
                    "Unsupported AI_PROVIDER '{provider}'. Use 'openai' or 'ollama'."
                )),
            ),
        };

        Self {
            provider,
            model,
            agent,
            setup_message,
        }
    }

    pub fn status(&self) -> AiStatus {
        AiStatus {
            provider: self.provider.clone(),
            model: self.model.clone(),
            configured: self.agent.is_some(),
            setup_message: self.setup_message.clone(),
        }
    }

    pub async fn chat(&self, prompt: String, history: Vec<Message>) -> Result<String, AiError> {
        let agent = self.agent.as_ref().ok_or_else(|| {
            AiError::Unconfigured(
                self.setup_message
                    .clone()
                    .unwrap_or_else(|| "The AI provider is not configured.".to_string()),
            )
        })?;

        let output = agent
            .chat(prompt, history)
            .await
            .map_err(|error| AiError::Provider(format!("AI request failed: {error}")))?;

        if output.trim().is_empty() {
            Err(AiError::Provider(
                "The model returned an empty response. Please try again.".to_string(),
            ))
        } else {
            Ok(output)
        }
    }
}

fn openai_agent(model: &str, system_prompt: &str) -> Result<AiAgent, String> {
    let api_key = env::var("OPENAI_API_KEY").map_err(|_| {
        "OpenAI is not configured yet. Set OPENAI_API_KEY and restart the server.".to_string()
    })?;
    let mut builder = openai::CompletionsClient::builder().api_key(api_key);
    if let Ok(base_url) = env::var("OPENAI_BASE_URL") {
        builder = builder.base_url(base_url);
    }
    let client = builder
        .build()
        .map_err(|error| format!("OpenAI client configuration failed: {error}"))?;
    let agent = client
        .agent(model)
        .name("loco-rig-chat")
        .preamble(system_prompt)
        .max_tokens(1024)
        .build();
    Ok(AiAgent::OpenAi(agent))
}

fn ollama_agent(model: &str, system_prompt: &str) -> Result<AiAgent, String> {
    let mut builder = ollama::Client::builder().api_key(Nothing);
    if let Ok(base_url) = env::var("OLLAMA_API_BASE_URL") {
        builder = builder.base_url(base_url);
    }
    let client = builder
        .build()
        .map_err(|error| format!("Ollama client configuration failed: {error}"))?;
    let agent = client
        .agent(model)
        .name("loco-rig-chat")
        .preamble(system_prompt)
        .max_tokens(1024)
        .build();
    Ok(AiAgent::Ollama(agent))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_does_not_expose_credentials() {
        let service = AiService {
            provider: "openai".to_string(),
            model: "test-model".to_string(),
            agent: None,
            setup_message: Some("Set OPENAI_API_KEY".to_string()),
        };
        let status = service.status();
        assert!(!status.configured);
        assert_eq!(status.model, "test-model");
    }
}
