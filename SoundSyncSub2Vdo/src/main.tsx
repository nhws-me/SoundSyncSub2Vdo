import React from "react";
import ReactDOM from "react-dom/client";
import { migrateLegacyStorage } from "./lib/storage/migrate";
import App from "./App";

migrateLegacyStorage();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
