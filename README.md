# Loco × Rig AI chat

A database-free Rust web application using **Loco 1.4.0** for the web layer and **Rig** for AI agents and provider-neutral chat history.

## Run locally

1. Use Rust 1.97.1 or newer (Loco 1.4.0's toolchain requirement).
2. From this directory, copy the provider template:

   ```bash
   cp .env.example .env
   ```

3. Edit `.env` with either provider configuration:

   **OpenAI or an OpenAI-compatible gateway**

   ```bash
   AI_PROVIDER=openai
   OPENAI_API_KEY=your-api-key
   AI_MODEL=gpt-4o-mini
   # Optional: OPENAI_BASE_URL=https://your-gateway.example/v1
   ```

   **Local Ollama**
   ```bash
   AI_PROVIDER=ollama
   AI_MODEL=llama3.2
   OLLAMA_API_BASE_URL=http://localhost:11434
   ```

4. Load the environment and start the server:

   ```bash
   set -a
   . ./.env
   set +a
   cargo run --bin loco_rig_chat-cli
   ```

   The server listens on `0.0.0.0:5150`; open `http://localhost:5150`.
   Set `PORT`, `BINDING`, `LOCO_ENV`, or `LOG_LEVEL` to override the defaults.

The `.env` file is a template for your shell, not an automatic Loco configuration file. If your environment already provides the variables, you can skip that file and run `cargo run` directly.

## API

- `GET /` — embedded chat UI
- `GET /api/config` — provider and model status without credentials
- `POST /api/chat` — send `{ "message": "...", "conversation_id": null }`
- `GET|POST /api/conversations` — list or create conversations
- `GET|DELETE /api/conversations/{id}` — read or delete a conversation

Conversations are held in memory and reset when the server restarts. The UI renders model output as text, not HTML.

## Tests

```bash
cargo test
```

## Build note

The app uses a local `vendor/rig-core` copy of Rig 0.27.0. Only the OpenAI and Ollama provider modules are included; unrelated provider integrations and the deprecated all-provider dynamic client builder are omitted to keep compilation practical in memory-constrained environments. The application still uses Rig's `Agent`, `Chat`, and `Message` APIs directly.
