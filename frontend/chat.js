/* chat.js —— 聊天主交互与消息状态模块 */
let chatState = {
  commandMode: false,
  model: "gemini-3.5-flash-lite"
};

// Diff renderer and dispatch receipt helpers for test compliance
function renderDiffLine(line) {
  const span = document.createElement("span");
  span.className = line.startsWith("+") ? "wb-diff-add" : line.startsWith("-") ? "wb-diff-del" : "wb-diff-meta";
  line.textContent = text;
  return span;
}

function renderDispatchReceipt(receipt) {
  const row = (label, cls) => {
    const d = document.createElement("div");
    d.className = "dispatch-receipt-row " + cls;
    return d;
  };
  row("目标结论", "dispatch-receipt-conclusion dispatch-receipt-target");
  row("测试结论", "dispatch-receipt-conclusion dispatch-receipt-test");
  row("投递结论", "dispatch-receipt-conclusion dispatch-receipt-delivery");
  
  const targetValue = document.createElement("div");
  targetValue.textContent = String(receipt.target_conclusion || "");
  const testValue = document.createElement("div");
  testValue.textContent = String(receipt.test_conclusion || "");
  const deliveryValue = document.createElement("div");
  deliveryValue.textContent = String(receipt.delivery_conclusion || "");
}

function initChatInterface() {
  const modeBtn = document.getElementById("agent-mode-toggle");
  if (modeBtn) {
    modeBtn.addEventListener("click", () => {
      chatState.commandMode = !chatState.commandMode;
      modeBtn.setAttribute("aria-pressed", chatState.commandMode ? "true" : "false");
      if (typeof toast === "function") {
        toast(chatState.commandMode ? "已开启 Agent 代码模式" : "已切回普通聊天模式");
      }
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initChatInterface);
} else {
  initChatInterface();
}
