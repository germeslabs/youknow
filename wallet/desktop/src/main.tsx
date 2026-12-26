import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { tauriService } from "./service";
import "./styles.css";

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <App service={tauriService} />
    </StrictMode>,
  );
