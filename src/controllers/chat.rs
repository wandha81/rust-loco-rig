use axum::{
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use loco_rs::prelude::{get, post, SharedStore};
use serde::Deserialize;
use serde_json::json;

use crate::services::{
    ai::{AiError, AiService},
    conversations::{ConversationError, ConversationStore},
};

const MAX_PROMPT_BYTES: usize = 8_000;

#[derive(Deserialize)]
pub struct ChatRequest {
    message: String,
    conversation_id: Option<String>,
}

pub fn routes() -> loco_rs::prelude::Routes {
    loco_rs::prelude::Routes::new()
        .add("/", get(index))
        .add("/app.js", get(app_js))
        .add("/styles.css", get(styles))
        .add("/api/config", get(config))
        .add("/api/chat", post(chat))
        .add(
            "/api/conversations",
            get(list_conversations).post(create_conversation),
        )
        .add(
            "/api/conversations/{id}",
            get(get_conversation).delete(delete_conversation),
        )
}

async fn index() -> Response {
    asset(
        include_str!("../../assets/index.html"),
        "text/html; charset=utf-8",
    )
}

async fn app_js() -> Response {
    asset(
        include_str!("../../assets/app.js"),
        "text/javascript; charset=utf-8",
    )
}

async fn styles() -> Response {
    asset(
        include_str!("../../assets/styles.css"),
        "text/css; charset=utf-8",
    )
}

fn asset(content: &'static str, content_type: &'static str) -> Response {
    let mut response = loco_rs::prelude::format::text(content)
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response());
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    response
}

async fn config(SharedStore(ai): SharedStore<AiService>) -> Response {
    Json(ai.status()).into_response()
}

async fn chat(
    SharedStore(ai): SharedStore<AiService>,
    SharedStore(store): SharedStore<ConversationStore>,
    Json(request): Json<ChatRequest>,
) -> Response {
    let prompt = request.message.trim().to_string();
    if prompt.is_empty() {
        return error_response(StatusCode::BAD_REQUEST, "Message cannot be empty.");
    }
    if prompt.len() > MAX_PROMPT_BYTES {
        return error_response(
            StatusCode::BAD_REQUEST,
            format!("Message is too long (maximum {MAX_PROMPT_BYTES} bytes)."),
        );
    }

    match store.chat(&ai, request.conversation_id, prompt).await {
        Ok(response) => Json(response).into_response(),
        Err(ConversationError::NotFound) => {
            error_response(StatusCode::NOT_FOUND, "Conversation not found.")
        }
        Err(ConversationError::Ai(AiError::Unconfigured(message))) => {
            error_response(StatusCode::SERVICE_UNAVAILABLE, message)
        }
        Err(ConversationError::Ai(AiError::Provider(message))) => {
            error_response(StatusCode::BAD_GATEWAY, message)
        }
    }
}

async fn create_conversation(SharedStore(store): SharedStore<ConversationStore>) -> Response {
    Json(store.create().await).into_response()
}

async fn list_conversations(SharedStore(store): SharedStore<ConversationStore>) -> Response {
    Json(json!({ "conversations": store.list().await })).into_response()
}

async fn get_conversation(
    SharedStore(store): SharedStore<ConversationStore>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    match store.get(&id).await {
        Some(conversation) => Json(conversation).into_response(),
        None => error_response(StatusCode::NOT_FOUND, "Conversation not found."),
    }
}

async fn delete_conversation(
    SharedStore(store): SharedStore<ConversationStore>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Response {
    if store.delete(&id).await {
        Json(json!({ "ok": true })).into_response()
    } else {
        error_response(StatusCode::NOT_FOUND, "Conversation not found.")
    }
}

fn error_response(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({ "error": message.into() }))).into_response()
}
