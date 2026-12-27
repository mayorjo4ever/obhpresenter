import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// This renderer has its own HTML entry (projector.html) instead of the
// default index.html the main control window uses — they're two separate
// windows, not routes within one page. The phone remote's page is built along
// with it, because the network server hands out this one folder.
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: ["projector.html", "remote.html"].map((page) => path.resolve(__dirname, page)),
    },
  },
});
