const state = {
  config: null,
  currentId: null,
  conversations: [],
  messages: [],
  sending: false,
};

const elements = {
  newChat: document.querySelector('#new-chat'),
  conversationList: document.querySelector('#conversation-list'),
  providerPill: document.querySelector('#provider-pill'),
  providerStatus: document.querySelector('#provider-status'),
  providerDot: document.querySelector('#provider-status-dot'),
  sidebarStatus: document.querySelector('#sidebar-status'),
  sidebarDot: document.querySelector('#sidebar-status-dot'),
  setupBanner: document.querySelector('#setup-banner'),
  setupMessage: document.querySelector('#setup-message'),
  messages: document.querySelector('#messages'),
  emptyState: document.querySelector('#empty-state'),
  form: document.querySelector('#chat-form'),
  prompt: document.querySelector('#prompt'),
  sendButton: document.querySelector('#send-button'),
  errorToast: document.querySelector('#error-toast'),
};

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed (${response.status})`);
  }
  return data;
}

function showError(message) {
  elements.errorToast.textContent = message;
  elements.errorToast.hidden = false;
  window.clearTimeout(showError.timeout);
  showError.timeout = window.setTimeout(() => {
    elements.errorToast.hidden = true;
  }, 7000);
}

function clearError() {
  elements.errorToast.hidden = true;
}

function renderProvider() {
  if (!state.config) return;
  const { configured, provider, model, setup_message: setupMessage } = state.config;
  const label = configured ? `${provider} · ${model}` : 'Provider setup needed';
  elements.providerStatus.textContent = label;
  elements.sidebarStatus.textContent = configured ? `${provider} connected` : 'Setup required';
  elements.providerDot.className = `status-dot ${configured ? 'online' : 'offline'}`;
  elements.sidebarDot.className = `status-dot ${configured ? 'online' : 'offline'}`;
  elements.providerPill.title = configured ? `${provider} / ${model}` : 'AI provider is not configured';
  elements.setupBanner.hidden = configured;
  if (!configured) {
    elements.setupMessage.textContent = setupMessage || 'Set the provider environment variables and restart the server.';
  }
  elements.sendButton.disabled = state.sending || !configured;
  elements.prompt.placeholder = configured ? 'Message your AI assistant…' : 'Connect a provider to send a message…';
}

function renderConversations() {
  elements.conversationList.replaceChildren();
  if (state.conversations.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'sidebar-empty';
    empty.textContent = 'No conversations yet';
    elements.conversationList.append(empty);
    return;
  }

  for (const conversation of state.conversations) {
    const item = document.createElement('div');
    item.className = 'conversation-item';

    const open = document.createElement('button');
    open.type = 'button';
    open.className = `conversation-open${conversation.id === state.currentId ? ' active' : ''}`;
    open.textContent = conversation.title;
    open.title = conversation.title;
    open.addEventListener('click', () => loadConversation(conversation.id));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'conversation-delete';
    remove.setAttribute('aria-label', `Delete ${conversation.title}`);
    remove.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v5m4-5v5"/></svg>';
    remove.addEventListener('click', () => deleteConversation(conversation.id));

    item.append(open, remove);
    elements.conversationList.append(item);
  }
}

function renderMessages() {
  elements.messages.replaceChildren();
  elements.emptyState.hidden = state.messages.length > 0 || state.sending;

  for (const message of state.messages) {
    const row = document.createElement('article');
    row.className = `message ${message.role}`;

    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = message.role === 'user' ? 'You' : 'AI';
    const body = document.createElement('div');
    body.className = 'message-body';
    const meta = document.createElement('div');
    meta.className = 'message-meta';
    meta.textContent = message.role === 'user' ? 'You' : 'Rig assistant';
    const content = document.createElement('div');
    content.className = 'message-content';
    // Model output is deliberately rendered as text, never as HTML.
    content.textContent = message.content;
    body.append(meta, content);
    row.append(avatar, body);
    elements.messages.append(row);
  }

  if (state.sending) {
    const row = document.createElement('article');
    row.className = 'message pending';
    const avatar = document.createElement('div');
    avatar.className = 'avatar';
    avatar.textContent = 'AI';
    const body = document.createElement('div');
    body.className = 'message-body';
    const content = document.createElement('div');
    content.className = 'message-content';
    const typing = document.createElement('span');
    typing.className = 'typing';
    typing.innerHTML = '<i></i><i></i><i></i>';
    content.append(typing);
    body.append(content);
    row.append(avatar, body);
    elements.messages.append(row);
  }

  elements.messages.parentElement.scrollTop = elements.messages.parentElement.scrollHeight;
}

async function refreshConversations() {
  const data = await api('/api/conversations');
  state.conversations = data.conversations || [];
  renderConversations();
}

async function loadConversation(id) {
  clearError();
  try {
    const conversation = await api(`/api/conversations/${encodeURIComponent(id)}`);
    state.currentId = conversation.id;
    state.messages = conversation.messages || [];
    renderMessages();
    renderConversations();
  } catch (error) {
    showError(error.message);
  }
}

function newConversation() {
  state.currentId = null;
  state.messages = [];
  clearError();
  renderMessages();
  renderConversations();
  elements.prompt.focus();
}

async function deleteConversation(id) {
  clearError();
  try {
    await api(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (state.currentId === id) newConversation();
    await refreshConversations();
  } catch (error) {
    showError(error.message);
  }
}

async function sendMessage(event) {
  event.preventDefault();
  if (state.sending || !state.config?.configured) return;
  const message = elements.prompt.value.trim();
  if (!message) return;

  state.sending = true;
  clearError();
  renderMessages();
  renderProvider();
  elements.prompt.value = '';

  try {
    const response = await api('/api/chat', {
      method: 'POST',
      body: JSON.stringify({ message, conversation_id: state.currentId }),
    });
    state.currentId = response.conversation_id;
    state.messages = response.conversation.messages || [];
    await refreshConversations();
  } catch (error) {
    // Put the prompt back so a failed provider request is not lost.
    elements.prompt.value = message;
    showError(error.message);
  } finally {
    state.sending = false;
    renderMessages();
    renderProvider();
    elements.prompt.focus();
  }
}

function autoResize() {
  elements.prompt.style.height = 'auto';
  elements.prompt.style.height = `${Math.min(elements.prompt.scrollHeight, 180)}px`;
}

elements.newChat.addEventListener('click', newConversation);
elements.form.addEventListener('submit', sendMessage);
elements.prompt.addEventListener('input', autoResize);
elements.prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    elements.form.requestSubmit();
  }
});
document.querySelectorAll('.suggestion').forEach((button) => {
  button.addEventListener('click', () => {
    elements.prompt.value = button.dataset.prompt;
    autoResize();
    elements.prompt.focus();
  });
});

async function init() {
  try {
    const [config, conversations] = await Promise.all([
      api('/api/config'),
      api('/api/conversations'),
    ]);
    state.config = config;
    state.conversations = conversations.conversations || [];
    renderProvider();
    renderConversations();
    renderMessages();
  } catch (error) {
    showError(`Could not load the app: ${error.message}`);
  }
}

init();
