import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { queryClient } from "./lib/query-client.js";
import { bootstrapSession } from "./lib/auth.js";
import { getMe } from "./lib/auth-api.js";
import { isPrefetching } from "./lib/prefetch-pages.js";
import "./index.css";

// One sign-in covers this site and the merchant portal: ask the API (the
// session cookie) whether this browser is signed in.
void bootstrapSession(getMe);

// Pages load on demand (R1). After a deploy, an open tab asks for page files
// that no longer exist; React.lazy keeps that failure, so only a full load
// recovers. Reload once per build to pick up the new one: if this same
// build has already reloaded, the file is really missing, so let the error
// screen show rather than loop. Offline, or when only Home's idle prefetch
// failed, there is nothing a reload would fix.
window.addEventListener("vite:preloadError", () => {
  if (!navigator.onLine || isPrefetching()) return;
  const key = "cral:chunk-reload-build";
  try {
    if (sessionStorage.getItem(key) === import.meta.url) return;
    sessionStorage.setItem(key, import.meta.url);
  } catch {
    return;
  }
  window.location.reload();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Last resort. SiteShell has its own boundary inside the frame, which
        catches almost everything and keeps the masthead; this one is for
        what breaks outside or underneath it - the router, a provider, an
        auth screen - where the alternative is a blank white page. */}
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
