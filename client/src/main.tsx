import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Component, StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

// Error boundary (K-BUG-37): one malformed field must not white-screen
// the whole app including the record. Plain-language fallback + retry.
class KronosErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidCatch(error: unknown) {
    console.error("[kronos] render failed", error);
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div style={{ padding: "3rem 1.25rem", textAlign: "center", fontFamily: "ui-monospace, monospace" }}>
        <p style={{ fontWeight: 700 }}>⚠ Kronos hit a display error.</p>
        <p style={{ marginTop: "0.75rem", lineHeight: 1.5 }}>
          Your record and history are stored safely on the server — nothing was lost or changed.
          Reloading usually clears this.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          style={{
            marginTop: "1.25rem", minHeight: "3rem", padding: "0.5rem 1.25rem",
            borderRadius: "0.5rem", border: "1px solid currentColor",
            background: "transparent", color: "inherit", fontWeight: 700, cursor: "pointer",
          }}
        >
          ⟳ Reload Kronos
        </button>
      </div>
    );
  }
}

const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// If you edit this file: keep `<QueryClientProvider client={spaceQueryClient}>`
// wrapping the app (every space shares the SDK's QueryClient), and keep
// BOTH the `hatch-space-root` class AND the `data-hatch-space-root`
// attribute on the outer div. The SDK styles select on
// `.hatch-space-root[data-hatch-space-root]` to apply mobile safe-area
// insets (notches, gesture bars, etc.), correct viewport sizing, and the
// hosting header/chrome offsets — dropping either breaks layout silently.
// Register the service worker on load, not only when push alerts are
// enabled: the static preview / standalone page gets its worker (push +
// installability) even before the Alerts card is touched. Scope is
// assets/pwa/ by design (see client/build.mjs); registration failure must
// never block the app.
if ("serviceWorker" in navigator && window.__KRONOS_PWA__) {
  const pwa = window.__KRONOS_PWA__;
  navigator.serviceWorker
    .register(new URL(pwa.swUrl, document.baseURI).href, {
      scope: new URL(pwa.scope, document.baseURI).href,
    })
    .catch(() => undefined);
}

createRoot(rootEl).render(
  <StrictMode>
    <QueryClientProvider client={spaceQueryClient}>
      <div className="hatch-space-root" data-hatch-space-root>
        <KronosErrorBoundary><App /></KronosErrorBoundary>
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
