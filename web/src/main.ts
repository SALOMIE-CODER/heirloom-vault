/**
 * Heirloom Vault — Dashboard entry point.
 * Renders the page shell and routes between views.
 */

import "./styles.css";
import { renderReadView } from "./views/read.js";
import { renderWriteView } from "./views/write.js";
import { renderAboutView } from "./views/about.js";
import { el } from "./ui.js";

type Page = "read" | "write" | "about";

function getInitialPage(): Page {
  const hash = window.location.hash.replace("#", "");
  if (hash === "write") return "write";
  if (hash === "about") return "about";
  return "read";
}

function buildShell(): void {
  const app = document.getElementById("app");
  if (!app) return;

  app.innerHTML = "";

  // Warning banner
  const banner = el("div", {
    className: "warning-banner",
    attrs: { role: "banner" },
  });
  banner.innerHTML =
    "⚠ <strong>Testnet only. Unaudited. Not for real funds.</strong> This dashboard interacts only with the Stellar testnet.";
  app.appendChild(banner);

  // Header
  const header = document.createElement("header");
  header.className = "site-header";
  const headerInner = el("div", { className: "app-wrapper" });

  const titleLink = document.createElement("a");
  titleLink.href = "#read";
  titleLink.className = "site-title";
  titleLink.textContent = "🏛 Heirloom Vault";

  const nav = document.createElement("nav");
  nav.setAttribute("aria-label", "Main navigation");
  const navList = el("ul", { className: "site-nav" });

  const navItems: Array<{ label: string; page: Page }> = [
    { label: "Read", page: "read" },
    { label: "Write", page: "write" },
    { label: "About", page: "about" },
  ];

  for (const item of navItems) {
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = `#${item.page}`;
    a.textContent = item.label;
    a.setAttribute("data-page", item.page);
    li.appendChild(a);
    navList.appendChild(li);
  }

  nav.appendChild(navList);
  headerInner.appendChild(titleLink);
  headerInner.appendChild(nav);
  header.appendChild(headerInner);
  app.appendChild(header);

  // Main content
  const main = document.createElement("main");
  main.id = "main-content";
  const mainInner = el("div", { className: "app-wrapper page-content" });
  mainInner.id = "page-container";
  main.appendChild(mainInner);
  app.appendChild(main);

  // Footer
  const footer = document.createElement("footer");
  footer.className = "site-footer";
  const footerInner = el("div", { className: "app-wrapper" });
  footerInner.innerHTML = `
    Heirloom Vault — testnet demo &nbsp;·&nbsp;
    Contract: <code>CCKP3VO7KR6YSSJKMSGODYRB4K47DBB7O4M2463LMS4PNDUL6FJ2MEG7</code>
    &nbsp;·&nbsp;
    <a href="https://github.com/your-repo/heirloom-vault" target="_blank" rel="noopener noreferrer">Source</a>
  `;
  footer.appendChild(footerInner);
  app.appendChild(footer);

  // Toast container
  const toastContainer = el("div", { attrs: { id: "toast-container", "aria-live": "polite" } });
  app.appendChild(toastContainer);

  // Screen reader live region
  const srLive = el("div", {
    attrs: {
      id: "sr-live",
      "aria-live": "polite",
      "aria-atomic": "true",
      class: "sr-only",
    },
  });
  app.appendChild(srLive);
}

function renderPage(page: Page): void {
  const container = document.getElementById("page-container");
  if (!container) return;

  // Update nav active state
  document.querySelectorAll(".site-nav a").forEach((a) => {
    a.classList.toggle("active", (a as HTMLAnchorElement).getAttribute("data-page") === page);
  });

  container.innerHTML = "";

  switch (page) {
    case "read":
      renderReadView(container);
      break;
    case "write":
      renderWriteView(container);
      break;
    case "about":
      renderAboutView(container);
      break;
  }
}

function init(): void {
  buildShell();

  let currentPage = getInitialPage();
  renderPage(currentPage);

  window.addEventListener("hashchange", () => {
    const hash = window.location.hash.replace("#", "") as Page;
    if (hash !== currentPage && ["read", "write", "about"].includes(hash)) {
      currentPage = hash;
      renderPage(currentPage);
    }
  });
}

init();
