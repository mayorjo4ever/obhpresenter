import React from "react";
import { createRoot } from "react-dom/client";
import RemoteApp from "./RemoteApp";
import { startConnection } from "./connection";
import "../styles/remote.css";

startConnection();

const root = createRoot(document.getElementById("root") as HTMLElement);
root.render(
  <React.StrictMode>
    <RemoteApp />
  </React.StrictMode>
);
