import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { OverlayApp } from "./OverlayApp";
import "./index.css";

const params = new URLSearchParams(window.location.search);
const isOverlayMode = params.get("mode") === "overlay";

if (isOverlayMode) {
  document.documentElement.classList.add("overlay-mode");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isOverlayMode ? <OverlayApp /> : <App />}
  </React.StrictMode>
);
