import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { MINI } from "./utils/miniWindow";
import "./App.css";

// Both windows load this page. The pill must never load the dashboard's stores.
const Root = lazy(() => (getCurrentWindow().label === MINI ? import("./components/FocusPill") : import("./App")));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Suspense fallback={null}><Root /></Suspense>
  </React.StrictMode>,
);
