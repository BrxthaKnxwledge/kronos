import { spaceQueryClient } from "@hatch/space-sdk/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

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
        <App />
      </div>
    </QueryClientProvider>
  </StrictMode>,
);
