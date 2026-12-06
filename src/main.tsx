import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { OverlayApp } from "./OverlayApp";
import { CrosshairOverlayApp } from "./CrosshairOverlayApp";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode");
const isOverlayMode = mode === "overlay";
const isCrosshairMode = mode === "crosshair";

if (isOverlayMode || isCrosshairMode) {
  document.documentElement.classList.add("overlay-mode");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary
      scope={
        isCrosshairMode
          ? "Crosshair Overlay"
          : isOverlayMode
          ? "Mini Game Bar Overlay"
          : "ZeroNoise"
      }
    >
      {isCrosshairMode ? (
        <CrosshairOverlayApp />
      ) : isOverlayMode ? (
        <OverlayApp />
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </React.StrictMode>
);
