import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import "./index.css";

// Frontend-only POC at /poc: no login and no API calls
const PocApp = lazy(() => import("./poc/PocApp"));
const isPoc = /^\/poc\/?$/.test(location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isPoc ? <Suspense><PocApp /></Suspense> : <App />}
  </StrictMode>,
);
