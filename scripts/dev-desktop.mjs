#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC_TAURI = path.join(ROOT, "src-tauri");
const DEV_PORT = Number(process.env.VITE_PORT || 1421);
const DEV_HOST = "127.0.0.1";
const DEV_URL = `http://${DEV_HOST}:${DEV_PORT}`;
const DEV_CONFIG = path.join(SRC_TAURI, "tauri.dev.conf.json");
const DEV_APP_BUNDLE = path.join(
  SRC_TAURI,
  "target",
  "debug",
  "bundle",
  "macos",
  "PaperMoon Dev.app"
);

const args = new Set(process.argv.slice(2));
const forceRebuild = args.has("--rebuild");
const watchBackend = !args.has("--no-watch");

function log(msg) {
  const ts = new Date().toLocaleTimeString("zh-CN", { hour12: false });
  console.log(`[${ts}] [dev:app] ${msg}`);
}

function isUrlReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on("error", () => resolve(false));
    req.setTimeout(1000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForUrl(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isUrlReady(url)) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function getLatestMtimeMs(targetPath) {
  if (!fs.existsSync(targetPath)) return 0;
  const stat = fs.statSync(targetPath);
  if (stat.isFile()) return stat.mtimeMs;
  if (!stat.isDirectory()) return 0;

  let latest = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "target" || entry.name === "gen") {
      continue;
    }
    const childMtime = getLatestMtimeMs(path.join(targetPath, entry.name));
    if (childMtime > latest) latest = childMtime;
  }
  return latest;
}

function getDevBundleBinaryMtime() {
  const macosDir = path.join(DEV_APP_BUNDLE, "Contents", "MacOS");
  if (!fs.existsSync(macosDir)) return 0;
  let latest = 0;
  for (const name of fs.readdirSync(macosDir)) {
    const p = path.join(macosDir, name);
    const st = fs.statSync(p);
    if (st.isFile() && st.mtimeMs > latest) latest = st.mtimeMs;
  }
  return latest;
}

function backendNeedsBuild() {
  if (forceRebuild) return true;
  const bundleMtime = getDevBundleBinaryMtime();
  if (bundleMtime === 0) return true;

  const inputs = [
    path.join(SRC_TAURI, "src"),
    path.join(SRC_TAURI, "capabilities"),
    path.join(SRC_TAURI, "Cargo.toml"),
    path.join(SRC_TAURI, "build.rs"),
    path.join(SRC_TAURI, "tauri.conf.json"),
    DEV_CONFIG,
  ];
  const latestSource = Math.max(...inputs.map(getLatestMtimeMs));
  return latestSource > bundleMtime;
}

function stopRunningDevApp() {
  if (process.platform !== "darwin") return;
  spawnSync("pkill", ["-f", "PaperMoon Dev.app/Contents/MacOS/"], {
    stdio: "ignore",
  });
}

function openDevApp() {
  if (!fs.existsSync(DEV_APP_BUNDLE)) {
    log(`未找到开发包: ${DEV_APP_BUNDLE}`);
    return;
  }
  stopRunningDevApp();
  if (process.platform === "darwin") {
    const res = spawnSync("open", ["-n", DEV_APP_BUNDLE], { stdio: "inherit" });
    if (res.status === 0) {
      log(`已启动开发版桌面应用: ${DEV_APP_BUNDLE}`);
    } else {
      log(`启动开发包失败 (exit=${res.status})`);
    }
  }
}

function buildDevBundle() {
  return new Promise((resolve) => {
    const start = Date.now();
    log("开始增量编译并打包 PaperMoon Dev.app（仅 Rust 调试包，跳过前端打包与签名）...");
    const child = spawn(
      "pnpm",
      [
        "exec",
        "tauri",
        "build",
        "--debug",
        "--bundles",
        "app",
        "--config",
        DEV_CONFIG,
        "--no-sign",
      ],
      {
        cwd: ROOT,
        stdio: "inherit",
        env: { ...process.env, VITE_PORT: String(DEV_PORT) },
      }
    );
    child.on("close", (code) => {
      const elapsed = ((Date.now() - start) / 1000).toFixed(1);
      if (code === 0) {
        log(`PaperMoon Dev.app 打包完成 (${elapsed}s)`);
        resolve(true);
      } else {
        log(`PaperMoon Dev.app 编译失败 (exit=${code}, ${elapsed}s)，等待下次修改自动重试`);
        resolve(false);
      }
    });
  });
}

async function startViteIfNeeded() {
  if (await isUrlReady(DEV_URL)) {
    log(`检测到 Vite 热更新服务已在 ${DEV_URL} 运行，直接复用`);
    return null;
  }
  log(`启动 Vite 前端热更新服务 (${DEV_URL})...`);
  const vite = spawn(
    "pnpm",
    ["exec", "vite", "--host", DEV_HOST, "--port", String(DEV_PORT), "--strictPort"],
    {
      cwd: ROOT,
      stdio: "inherit",
      env: { ...process.env, VITE_PORT: String(DEV_PORT) },
    }
  );
  const ready = await waitForUrl(DEV_URL, 20000);
  if (!ready) {
    log(`等待 Vite 启动超时 (${DEV_URL})`);
    vite.kill("SIGTERM");
    process.exit(1);
  }
  log(`Vite 热更新已就绪: ${DEV_URL}（修改 src/ 仅触发前端热更，不重打开发包）`);
  return vite;
}

function shouldIgnoreChange(filename) {
  if (!filename) return true;
  const base = path.basename(String(filename));
  if (
    base.startsWith(".") ||
    base.endsWith("~") ||
    base.endsWith(".swp") ||
    base.endsWith(".tmp")
  ) {
    return true;
  }
  return false;
}

function setupBackendWatchers() {
  const watchers = [];
  let debounceTimer = null;
  let building = false;
  let pendingReason = null;

  async function triggerRebuild(reason) {
    if (building) {
      pendingReason = reason;
      return;
    }
    building = true;
    try {
      log(`检测到服务端变动 (${reason})，触发自动增量重打开发包...`);
      const ok = await buildDevBundle();
      if (ok) {
        openDevApp();
      }
    } finally {
      building = false;
      if (pendingReason) {
        const next = pendingReason;
        pendingReason = null;
        triggerRebuild(next);
      }
    }
  }

  function schedule(label) {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      triggerRebuild(label);
    }, 400);
  }

  const dirTargets = [
    path.join(SRC_TAURI, "src"),
    path.join(SRC_TAURI, "capabilities"),
  ];
  for (const dir of dirTargets) {
    if (!fs.existsSync(dir)) continue;
    const w = fs.watch(dir, { recursive: true }, (_event, filename) => {
      if (shouldIgnoreChange(filename)) return;
      schedule(path.join(path.relative(ROOT, dir), String(filename)));
    });
    watchers.push(w);
  }

  const fileTargets = [
    path.join(SRC_TAURI, "Cargo.toml"),
    path.join(SRC_TAURI, "build.rs"),
    path.join(SRC_TAURI, "tauri.conf.json"),
    DEV_CONFIG,
  ];
  for (const file of fileTargets) {
    if (!fs.existsSync(file)) continue;
    const w = fs.watch(file, () => {
      schedule(path.relative(ROOT, file));
    });
    watchers.push(w);
  }

  log("已开启服务端监听 (src-tauri/src, Cargo.toml, tauri*.conf.json)：改前端不重打包，改后端自动重打并重启开发包");
  return watchers;
}

async function main() {
  const viteProc = await startViteIfNeeded();

  if (backendNeedsBuild()) {
    const ok = await buildDevBundle();
    if (!ok) {
      log("首次构建 PaperMoon Dev.app 失败，保留监听等待修复后自动重编");
    } else {
      openDevApp();
    }
  } else {
    log("PaperMoon Dev.app 已是最新，跳过 Cargo 编译直接启动开发包");
    openDevApp();
  }

  const watchers = watchBackend ? setupBackendWatchers() : [];

  function shutdown() {
    log("正在退出开发联调守护进程...");
    for (const w of watchers) {
      try {
        w.close();
      } catch {}
    }
    if (viteProc && !viteProc.killed) {
      viteProc.kill("SIGTERM");
    }
    process.exit(0);
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[dev:app] fatal:", err);
  process.exit(1);
});
