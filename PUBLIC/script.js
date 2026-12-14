// ============================================================================
// Deep Learning PDF Chatbot - Frontend Script
// Communicates with the FastAPI backend via POST /chat
// ============================================================================

// 1. DOM Elements
const chatContainer = document.getElementById("chat-container");
const chatMessages = document.getElementById("chat-messages");
const welcomeScreen = document.getElementById("welcome-screen");
const chatForm = document.getElementById("chat-form");
const messageInput = document.getElementById("message-input");
const sendBtn = document.getElementById("send-btn");
const newChatBtn = document.getElementById("new-chat-btn");
const themeToggleBtn = document.getElementById("theme-toggle");
const statusBadge = document.getElementById("status-badge");
const statusText = document.getElementById("status-text");
const sampleButtons = document.querySelectorAll(".sample-btn");

// 2. Application State
let sessionId = createSessionId();
let isWaitingForReply = false;

// ============================================================================
// 3. Helper Functions
// ============================================================================

/**
 * Generates a unique ID for each chat session so the backend keeps
 * separate conversation histories per chat.
 */
function createSessionId() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return "session-" + Date.now() + "-" + Math.random().toString(16).slice(2);
}

/**
 * Returns a short readable timestamp (e.g., "03:45 PM").
 */
function getCurrentTime() {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

/**
 * Updates the status pill in the header ("ready", "busy", or "error").
 */
function setStatus(state, label) {
  statusBadge.classList.remove("busy", "error");
  if (state === "busy" || state === "error") {
    statusBadge.classList.add(state);
  }
  statusText.textContent = label;
}

/**
 * Smoothly scrolls the chat area to the newest message.
 */
function scrollToBottom() {
  chatContainer.scrollTop = chatContainer.scrollHeight;
}

/**
 * Automatically adjusts textarea height to fit typed lines.
 */
function resizeInput() {
  messageInput.style.height = "auto";
  messageInput.style.height = Math.min(messageInput.scrollHeight, 140) + "px";
}

/**
 * Escapes HTML special characters to prevent XSS before formatting text.
 */
function escapeHtml(text) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Converts basic inline markdown (**bold** and `code`) in already-escaped text.
 */
function formatInlineMarkdown(escapedLine) {
  return escapedLine
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
}

/**
 * Safely converts plain/markdown-style bot responses into clean HTML
 * supporting paragraphs, bullet lists (- or *), and numbered lists (1.).
 */
function formatBotMessage(rawText) {
  const escaped = escapeHtml(rawText.trim());
  const lines = escaped.split(/\r?\n/);

  const htmlParts = [];
  let listType = null; // "ul" or "ol"

  function closeList() {
    if (listType) {
      htmlParts.push(`</${listType}>`);
      listType = null;
    }
  }

  for (const line of lines) {
    const trimmed = line.trim();

    if (!trimmed) {
      closeList();
      continue;
    }

    const bulletMatch = trimmed.match(/^[-*]\s+(.+)$/);
    const numberMatch = trimmed.match(/^\d+\.\s+(.+)$/);

    if (bulletMatch) {
      if (listType !== "ul") {
        closeList();
        listType = "ul";
        htmlParts.push("<ul>");
      }
      htmlParts.push(`<li>${formatInlineMarkdown(bulletMatch[1])}</li>`);
    } else if (numberMatch) {
      if (listType !== "ol") {
        closeList();
        listType = "ol";
        htmlParts.push("<ol>");
      }
      htmlParts.push(`<li>${formatInlineMarkdown(numberMatch[1])}</li>`);
    } else {
      closeList();
      htmlParts.push(`<p>${formatInlineMarkdown(trimmed)}</p>`);
    }
  }

  closeList();
  return htmlParts.join("") || `<p>${escaped}</p>`;
}

// ============================================================================
// 4. Message Rendering
// ============================================================================

/**
 * Adds a user or bot message bubble to the chat window.
 */
function addMessage(text, sender, isError = false) {
  welcomeScreen.classList.add("hidden");

  const row = document.createElement("div");
  row.className = `message-row ${sender}` + (isError ? " error" : "");

  const meta = document.createElement("div");
  meta.className = "message-meta";
  meta.textContent = `${sender === "user" ? "You" : "Woodland Spirit"} • ${getCurrentTime()}`;

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";

  if (sender === "user") {
    bubble.textContent = text;
  } else if (isError) {
    bubble.textContent = text;
  } else {
    bubble.innerHTML = formatBotMessage(text);
  }

  row.appendChild(meta);
  row.appendChild(bubble);

  // Add a Copy button on valid assistant answers
  if (sender === "bot" && !isError) {
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "copy-btn";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        copyBtn.textContent = "Copied!";
        setTimeout(() => {
          copyBtn.textContent = "Copy";
        }, 1500);
      } catch {
        copyBtn.textContent = "Copy failed";
      }
    });
    row.appendChild(copyBtn);
  }

  chatMessages.appendChild(row);
  scrollToBottom();
  return row;
}

/**
 * Shows an animated "thinking" indicator while waiting for the backend.
 */
function showThinkingIndicator() {
  welcomeScreen.classList.add("hidden");

  const row = document.createElement("div");
  row.className = "message-row bot";

  const meta = document.createElement("div");
  meta.className = "message-meta";
  meta.textContent = "Woodland Spirit • Gathering...";

  const bubble = document.createElement("div");
  bubble.className = "message-bubble";
  bubble.innerHTML = `<div class="typing-dots" aria-label="Thinking"><span></span><span></span><span></span></div>`;

  row.appendChild(meta);
  row.appendChild(bubble);
  chatMessages.appendChild(row);
  scrollToBottom();
  return row;
}

// ============================================================================
// 5. Backend Communication
// ============================================================================

/**
 * Sends the user's question to POST /chat and displays the backend reply.
 */
async function sendMessage(rawText) {
  const message = rawText.trim();
  if (!message || isWaitingForReply) return;

  isWaitingForReply = true;
  sendBtn.disabled = true;
  setStatus("busy", "Gathering...");

  addMessage(message, "user");
  messageInput.value = "";
  resizeInput();

  const thinkingRow = showThinkingIndicator();

  try {
    const response = await fetch("/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: message,
        session_id: sessionId,
      }),
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const data = await response.json();
    thinkingRow.remove();

    if (typeof data.answer === "string" && data.answer.trim() !== "") {
      addMessage(data.answer, "bot");
    } else {
      addMessage("The server returned an empty response.", "bot", true);
    }

    setStatus("ready", "Ready");
  } catch (error) {
    thinkingRow.remove();
    addMessage(`Error: ${error.message}`, "bot", true);
    setStatus("error", "Error");
  } finally {
    isWaitingForReply = false;
    sendBtn.disabled = false;
    messageInput.focus();
  }
}

// ============================================================================
// 6. Session & Theme Controls
// ============================================================================

function startNewChat() {
  if (isWaitingForReply) return;
  sessionId = createSessionId();
  chatMessages.innerHTML = "";
  welcomeScreen.classList.remove("hidden");
  setStatus("ready", "Ready");
  messageInput.focus();
}

function applySavedTheme() {
  const saved = localStorage.getItem("theme");
  const isDark = saved === "dark";
  document.body.classList.toggle("dark", isDark);
  themeToggleBtn.textContent = isDark ? "Sunlit Glade" : "Moonlit Woods";
}

function toggleTheme() {
  const isDark = document.body.classList.toggle("dark");
  localStorage.setItem("theme", isDark ? "dark" : "light");
  themeToggleBtn.textContent = isDark ? "Sunlit Glade" : "Moonlit Woods";
}

// ============================================================================
// 7. Event Listeners
// ============================================================================

chatForm.addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(messageInput.value);
});

messageInput.addEventListener("input", resizeInput);

messageInput.addEventListener("keydown", (event) => {
  // Send on Enter; allow Shift+Enter for multi-line questions
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    sendMessage(messageInput.value);
  }
});

newChatBtn.addEventListener("click", startNewChat);
themeToggleBtn.addEventListener("click", toggleTheme);

sampleButtons.forEach((button) => {
  button.addEventListener("click", () => {
    sendMessage(button.textContent);
  });
});

// Initialize theme and focus input on page load
applySavedTheme();
messageInput.focus();
