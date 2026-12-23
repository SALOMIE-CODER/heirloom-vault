/**
 * UI rendering utilities: DOM helpers, state announcements, component builders.
 */

/** Create an element with optional className and text content. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: {
    className?: string;
    text?: string;
    html?: string;
    attrs?: Record<string, string>;
    children?: HTMLElement[];
  },
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (options?.className) element.className = options.className;
  if (options?.text) element.textContent = options.text;
  if (options?.html) element.innerHTML = options.html;
  if (options?.attrs) {
    for (const [k, v] of Object.entries(options.attrs)) {
      element.setAttribute(k, v);
    }
  }
  if (options?.children) {
    for (const child of options.children) {
      element.appendChild(child);
    }
  }
  return element;
}

/** Announce a message to screen readers via an ARIA live region. */
export function announce(message: string, assertive = false): void {
  const liveEl = document.getElementById("sr-live") as HTMLElement | null;
  if (liveEl) {
    liveEl.setAttribute("aria-live", assertive ? "assertive" : "polite");
    liveEl.textContent = message;
    // Reset after a tick so repeated identical messages are re-announced
    setTimeout(() => {
      liveEl.textContent = "";
    }, 500);
  }
}

/** Show a loading spinner inside a container. */
export function showLoading(container: HTMLElement, message = "Loading…"): void {
  container.innerHTML = "";
  const wrapper = el("div", { className: "loading-state" });
  const spinner = el("div", { className: "spinner", attrs: { role: "status", "aria-label": "Loading" } });
  const msg = el("p", { text: message });
  wrapper.appendChild(spinner);
  wrapper.appendChild(msg);
  container.appendChild(wrapper);
  announce(message);
}

/** Show an error message inside a container. */
export function showError(container: HTMLElement, message: string): void {
  container.innerHTML = "";
  const wrapper = el("div", { className: "error-state", attrs: { role: "alert" } });
  const icon = el("span", { className: "error-icon", text: "⚠" });
  const msg = el("p", { text: message });
  wrapper.appendChild(icon);
  wrapper.appendChild(msg);
  container.appendChild(wrapper);
  announce(message, true);
}

/** Show an empty state message inside a container. */
export function showEmpty(container: HTMLElement, message: string): void {
  container.innerHTML = "";
  const wrapper = el("div", { className: "empty-state" });
  wrapper.textContent = message;
  container.appendChild(wrapper);
}

/** Create a labeled form field. */
export function labeledField(
  labelText: string,
  inputEl: HTMLElement,
  hint?: string,
  errorId?: string,
): HTMLElement {
  const wrapper = el("div", { className: "field" });
  const label = document.createElement("label");
  label.textContent = labelText;
  if (inputEl.id) label.htmlFor = inputEl.id;
  wrapper.appendChild(label);
  if (hint) {
    const hintEl = el("span", { className: "field-hint", text: hint });
    wrapper.appendChild(hintEl);
  }
  wrapper.appendChild(inputEl);
  if (errorId) {
    const errorEl = el("span", {
      className: "field-error",
      attrs: { id: errorId, role: "alert", "aria-live": "polite" },
    });
    wrapper.appendChild(errorEl);
    if (inputEl instanceof HTMLInputElement || inputEl instanceof HTMLSelectElement) {
      inputEl.setAttribute("aria-describedby", errorId);
    }
  }
  return wrapper;
}

/** Build an expandable "Details" section. */
export function buildDetails(summary: string, content: string): HTMLDetailsElement {
  const details = document.createElement("details");
  details.className = "raw-details";
  const summaryEl = document.createElement("summary");
  summaryEl.textContent = summary;
  const pre = el("pre", { className: "raw-json" });
  pre.textContent = content;
  details.appendChild(summaryEl);
  details.appendChild(pre);
  return details;
}

/** Build a step-indicator for the write flow. */
export function buildStepIndicator(steps: string[], currentStep: number): HTMLElement {
  const wrapper = el("div", { className: "step-indicator", attrs: { "aria-label": "Transaction steps" } });
  steps.forEach((step, i) => {
    const stepEl = el("div", {
      className: `step ${i < currentStep ? "step-done" : i === currentStep ? "step-current" : "step-pending"}`,
      text: step,
    });
    if (i === currentStep) stepEl.setAttribute("aria-current", "step");
    wrapper.appendChild(stepEl);
    if (i < steps.length - 1) {
      wrapper.appendChild(el("span", { className: "step-arrow", text: "→" }));
    }
  });
  return wrapper;
}

/** Create a toast notification. */
export function showToast(message: string, type: "success" | "error" | "info" = "info"): void {
  const container = document.getElementById("toast-container");
  if (!container) return;

  const toast = el("div", {
    className: `toast toast-${type}`,
    text: message,
    attrs: { role: "status", "aria-live": "polite" },
  });

  container.appendChild(toast);
  announce(message);

  setTimeout(() => {
    toast.classList.add("toast-fade");
    setTimeout(() => toast.remove(), 400);
  }, 4000);
}

/** Build a copy button that copies text to clipboard. */
export function buildCopyButton(textToCopy: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.className = "copy-btn";
  btn.textContent = "Copy";
  btn.setAttribute("type", "button");
  btn.setAttribute("aria-label", "Copy to clipboard");
  btn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(textToCopy);
      btn.textContent = "Copied!";
      setTimeout(() => { btn.textContent = "Copy"; }, 2000);
    } catch {
      btn.textContent = "Failed";
    }
  });
  return btn;
}

/** Build an explorer link for a transaction hash. */
export function explorerLink(hash: string): HTMLAnchorElement {
  const a = document.createElement("a");
  a.href = `https://stellar.expert/explorer/testnet/tx/${hash}`;
  a.textContent = `${hash.slice(0, 12)}…`;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  a.className = "explorer-link";
  a.setAttribute("aria-label", `View transaction ${hash} on stellar.expert`);
  return a;
}

/** Build a "confirm action" modal overlay. */
export function buildConfirmModal(
  title: string,
  body: HTMLElement | string,
  onConfirm: () => void,
  onCancel: () => void,
): HTMLElement {
  const overlay = el("div", { className: "modal-overlay", attrs: { role: "dialog", "aria-modal": "true", "aria-labelledby": "modal-title" } });
  const modal = el("div", { className: "modal" });

  const titleEl = el("h2", {
    className: "modal-title",
    text: title,
    attrs: { id: "modal-title" },
  });

  const bodyEl = el("div", { className: "modal-body" });
  if (typeof body === "string") {
    bodyEl.textContent = body;
  } else {
    bodyEl.appendChild(body);
  }

  const actions = el("div", { className: "modal-actions" });
  const confirmBtn = el("button", {
    className: "btn btn-primary",
    text: "Confirm",
    attrs: { type: "button" },
  });
  const cancelBtn = el("button", {
    className: "btn btn-secondary",
    text: "Cancel",
    attrs: { type: "button" },
  });

  confirmBtn.addEventListener("click", () => {
    overlay.remove();
    onConfirm();
  });
  cancelBtn.addEventListener("click", () => {
    overlay.remove();
    onCancel();
  });

  actions.appendChild(cancelBtn);
  actions.appendChild(confirmBtn);
  modal.appendChild(titleEl);
  modal.appendChild(bodyEl);
  modal.appendChild(actions);
  overlay.appendChild(modal);

  // Close on Escape
  const handleKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") {
      overlay.remove();
      document.removeEventListener("keydown", handleKey);
      onCancel();
    }
  };
  document.addEventListener("keydown", handleKey);

  return overlay;
}
