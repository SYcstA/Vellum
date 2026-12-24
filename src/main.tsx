import React, { Suspense, lazy } from "react";
import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { floating, hasMain } from "./store/shared";
import { MINI } from "./utils/miniWindow";
import "./App.css";

// All windows load this page. The pill must never load the dashboard's stores.
const Root = lazy(() =>
  getCurrentWindow().label === MINI ? import("./components/FocusPill")
    : floating ? import("./FloatingWidget") : import("./App"));

// Without the main window a widget would start stores of its own.
if (floating && !hasMain()) void getCurrentWindow().destroy();
else ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Suspense fallback={null}><Root /></Suspense>
  </React.StrictMode>,
);
