import "@fontsource/plus-jakarta-sans/400.css";
import "@fontsource/plus-jakarta-sans/500.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/500.css";
import "@fontsource/jetbrains-mono/600.css";

import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { OverlayApp } from "./OverlayApp";
import { CrosshairOverlayApp } from "./CrosshairOverlayApp";
import { BatteryBarApp } from "./BatteryBarApp";
import { ErrorBoundary } from "./components/ErrorBoundary";
import "./index.css";

const params = new URLSearchParams(window.location.search);
const mode = params.get("mode");
const isOverlayMode = mode === "overlay";
const isCrosshairMode = mode === "crosshair";
const isBatteryBarMode = mode === "battery-bar";

if (isOverlayMode || isCrosshairMode || isBatteryBarMode) {
  document.documentElement.classList.add("overlay-mode");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary
      scope={
        isBatteryBarMode
          ? "Wireless Battery Taskbar Badge"
          : isCrosshairMode
          ? "Crosshair Overlay"
          : isOverlayMode
          ? "Mini Game Bar Overlay"
          : "ZeroNoise"
      }
    >
      {isBatteryBarMode ? (
        <BatteryBarApp />
      ) : isCrosshairMode ? (
        <CrosshairOverlayApp />
      ) : isOverlayMode ? (
        <OverlayApp />
      ) : (
        <App />
      )}
    </ErrorBoundary>
  </React.StrictMode>
);
