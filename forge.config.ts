import type { ForgeConfig } from "@electron-forge/shared-types";
import path from "node:path";
import { MakerSquirrel } from "@electron-forge/maker-squirrel";
import { MakerZIP } from "@electron-forge/maker-zip";
import { MakerRpm } from "@electron-forge/maker-rpm";
import { MakerDeb } from "@electron-forge/maker-deb";
import { VitePlugin } from "@electron-forge/plugin-vite";
import { FusesPlugin } from "@electron-forge/plugin-fuses";
import { FuseV1Options, FuseVersion } from "@electron/fuses";
import { fetchSpeechModel } from "./scripts/fetchSpeechModel";

const speechModelDir = path.resolve(__dirname, "speech-model");

// The engine is native code, which Vite can't bundle. The npm packages call
// Windows "win" where Node says "win32".
const platform = process.platform === "win32" ? "win" : process.platform;
const speechEngineDirs = ["sherpa-onnx-node", `sherpa-onnx-${platform}-${process.arch}`].map(
  (name) => path.resolve(__dirname, "node_modules", name)
);

const config: ForgeConfig = {
  packagerConfig: {
    asar: true,
    // Extension is deliberately omitted — Forge appends .ico on Windows
    // and .icns on macOS automatically. Linux ignores this option; the
    // window icon there comes from main.ts's BrowserWindow icon instead.
    icon: path.resolve(__dirname, "assets/icon"),
    // Copies the assets folder and the speech engine into the packaged app's resources dir
    // (outside the asar archive) so they're readable at runtime by path.
    extraResource: [path.resolve(__dirname, "assets"), speechModelDir, ...speechEngineDirs],
  },
  rebuildConfig: {},
  hooks: {
    generateAssets: () => fetchSpeechModel(speechModelDir),
  },
  makers: [
    new MakerSquirrel({}),
    new MakerZIP({}, ["darwin", "linux", "win32"]),
    new MakerRpm({}),
    new MakerDeb({}),
  ],
  plugins: [
    new VitePlugin({
      build: [
        {
          entry: "src/main/main.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/main/speechWorker.ts",
          config: "vite.main.config.ts",
          target: "main",
        },
        {
          entry: "src/preload.ts",
          config: "vite.preload.config.ts",
          target: "preload",
        },
      ],
      renderer: [
        { name: "main_window", config: "vite.renderer.config.ts" },
        { name: "projector_window", config: "vite.projector.config.ts" },
      ],
    }),
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
