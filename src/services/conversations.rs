use std::{collections::HashMap, sync::Arc};

use chrono::{DateTime, Utc};
use rig::completion::Message;
use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, RwLock};
use uuid::Uuid;

use super::ai::{AiError, AiService};

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct ConversationSummary {
    pub id: String,
    pub title: String,
    pub created_at: DateTime<Utc>,
    pub message_count: usize,
}

#[derive(Clone, Debug, Serialize)]
pub struct ConversationView {
    pub id: String,
    pub title: String,
    pub created_at: DateTime<Utc>,
    pub messages: Vec<ChatMessage>,
}

#[derive(Clone, Debug, Serialize)]
pub struct ChatResponse {
    pub conversation_id: String,
    pub reply: String,
    pub conversation: ConversationView,
}

#[derive(Debug)]
pub enum ConversationError {
    NotFound,
    Ai(AiError),
}

#[derive(Clone, Default)]
pub struct ConversationStore {
    conversations: Arc<RwLock<HashMap<String, Arc<Conversation>>>>,
}

struct Conversation {
    id: String,
    created_at: DateTime<Utc>,
    state: Mutex<ConversationState>,
}

struct ConversationState {
    title: String,
    messages: Vec<ChatMessage>,
    // Rig's provider-neutral history is kept alongside the display messages.
    history: Vec<Message>,
}

impl Conversation {
    fn new() -> Self {
        Self {
            id: Uuid::new_v4().to_string(),
            created_at: Utc::now(),
            state: Mutex::new(ConversationState {
                title: "New conversation".to_string(),
                messages: Vec::new(),
                history: Vec::new(),
            }),
        }
    }

    async fn view(&self) -> ConversationView {
        let state = self.state.lock().await;
        ConversationView {
            id: self.id.clone(),
            title: state.title.clone(),
            created_at: self.created_at,
            messages: state.messages.clone(),
        }
    }
}

impl ConversationStore {
    pub async fn create(&self) -> ConversationView {
        let conversation = Arc::new(Conversation::new());
        self.conversations
            .write()
            .await
            .insert(conversation.id.clone(), conversation.clone());
        conversation.view().await
    }

    pub async fn list(&self) -> Vec<ConversationSummary> {
        let conversations: Vec<Arc<Conversation>> =
            self.conversations.read().await.values().cloned().collect();
        let mut summaries = Vec::with_capacity(conversations.len());

        for conversation in conversations {
            let state = conversation.state.lock().await;
            summaries.push(ConversationSummary {
                id: conversation.id.clone(),
                title: state.title.clone(),
                created_at: conversation.created_at,
                message_count: state.messages.len(),
            });
        }

        summaries.sort_by(|a, b| b.created_at.cmp(&a.created_at));
        summaries
    }

    pub async fn get(&self, id: &str) -> Option<ConversationView> {
        let conversation = self.conversations.read().await.get(id).cloned()?;
        Some(conversation.view().await)
    }

    pub async fn delete(&self, id: &str) -> bool {
        self.conversations.write().await.remove(id).is_some()
    }

    pub async fn chat(
        &self,
        ai: &AiService,
        conversation_id: Option<String>,
        prompt: String,
    ) -> Result<ChatResponse, ConversationError> {
        let (conversation, is_new) = match conversation_id {
            Some(id) => (
                self.conversations
                    .read()
                    .await
                    .get(&id)
                    .cloned()
                    .ok_or(ConversationError::NotFound)?,
                false,
            ),
            None => (Arc::new(Conversation::new()), true),
        };

        // Each conversation has its own lock. A slow model request therefore
        // does not block chats in other conversations.
        let mut state = conversation.state.lock().await;
        let reply = ai
            .chat(prompt.clone(), state.history.clone())
            .await
            .map_err(ConversationError::Ai)?;

        // Rig's Chat API returns the answer; commit both sides to the
        // provider-neutral history only after a successful request.
        state.history.push(Message::user(prompt.clone()));
        state.history.push(Message::assistant(reply.clone()));
        state.messages.push(ChatMessage {
            role: "user".to_string(),
            content: prompt.clone(),
        });
        state.messages.push(ChatMessage {
            role: "assistant".to_string(),
            content: reply.clone(),
        });
        if state.messages.len() == 2 {
            state.title = conversation_title(&prompt);
        }

        let view = ConversationView {
            id: conversation.id.clone(),
            title: state.title.clone(),
            created_at: conversation.created_at,
            messages: state.messages.clone(),
        };
        if is_new {
            self.conversations
                .write()
                .await
                .insert(conversation.id.clone(), conversation.clone());
        }
        Ok(ChatResponse {
            conversation_id: conversation.id.clone(),
            reply,
            conversation: view,
        })
    }
}

fn conversation_title(prompt: &str) -> String {
    let first_line = prompt.lines().next().unwrap_or(prompt).trim();
    let mut chars = first_line.chars();
    let title: String = chars.by_ref().take(48).collect();
    if chars.next().is_some() {
        format!("{title}…")
    } else if title.is_empty() {
        "New conversation".to_string()
    } else {
        title
    }
}

#[cfg(test)]
mod tests {
    use super::conversation_title;

    #[test]
    fn titles_are_short_and_readable() {
        assert_eq!(
            conversation_title("  Explain Rust ownership  "),
            "Explain Rust ownership"
        );
        assert_eq!(conversation_title("first line\nsecond line"), "first line");
        assert!(conversation_title(&"x".repeat(60)).ends_with('…'));
    }
}
