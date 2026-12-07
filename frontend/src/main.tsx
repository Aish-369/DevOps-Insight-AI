import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { getCanonicalProductionRedirectUrl } from "./lib/canonicalProductionUrl";
import "./index.css";

// Normalize known production aliases before rendering any route. This ensures
// the Supabase session is created and read on one stable browser origin.
const canonicalRedirectUrl = getCanonicalProductionRedirectUrl(window.location.href);

if (canonicalRedirectUrl) {
  window.location.replace(canonicalRedirectUrl);
} else {
  const rootElement = document.getElementById("root");
  if (!rootElement) throw new Error("The application root element (#root) was not found.");

  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </React.StrictMode>,
  );
}
