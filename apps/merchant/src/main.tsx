import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { App } from "./App.js";
import { ErrorBoundary } from "./components/ErrorBoundary.js";
import { queryClient } from "./lib/query-client.js";
import { bootstrapSession } from "./lib/auth.js";
import { getMe } from "./lib/auth-api.js";
import "./index.css";

// One sign-in covers this portal and the customer site: ask the API (the
// session cookie) whether this browser is signed in, and as whom.
void bootstrapSession(getMe);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* Last resort. AppLayout has its own boundary inside the shell, which
        catches almost everything and keeps the nav; this one is for what
        breaks outside or underneath it - the router, a provider, an auth
        screen - where the alternative is a blank white page. */}
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
