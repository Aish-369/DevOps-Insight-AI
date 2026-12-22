import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./components/auth/AuthProvider";
import { getCanonicalProductionRedirectUrl } from "./lib/canonicalProductionUrl";
import "./index.css";

const canonicalRedirectUrl = getCanonicalProductionRedirectUrl(window.location.href);

if (canonicalRedirectUrl) {
  window.location.replace(canonicalRedirectUrl);
} else {
  const rootElement = document.getElementById("root");
  if (!rootElement) throw new Error("The application root element (#root) was not found.");

  ReactDOM.createRoot(rootElement).render(
    <React.StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </React.StrictMode>,
  );
}
