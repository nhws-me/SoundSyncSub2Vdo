import React from "react";
import ReactDOM from "react-dom/client";
import { migrateLegacyStorage } from "./lib/storage/migrate";
import { ErrorBoundary } from "./components/ErrorBoundary";
import App from "./App";

migrateLegacyStorage();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
