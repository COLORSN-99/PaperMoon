import React, { useEffect, useState, useCallback, useRef } from "react";
import {
  Swords,
  Users,
  Smartphone,
  Gift,
  Coins,
  Compass,
  Settings,
  AlertCircle,
} from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { backend } from "./bridge";
import { useTheme } from "./theme";
import type {
  AdbDiscoveryStatus,
  AppSettings,
  BattlePreset,
  EngineLogEntry,
  EngineStatusSnapshot,
  FpCeConfig,
  GameDataBundle,
  LotteryConfig,
  TemplateMeta,
} from "./types";
import { TopControlBar } from "./components/TopControlBar";
import { DeviceConnectionPanel } from "./components/DeviceConnectionPanel";
import { BattlePlannerPanel } from "./components/BattlePlannerPanel";
import { SupportConfigPanel } from "./components/SupportConfigPanel";
import { ToolsLotteryAndFpPanel } from "./components/ToolsLotteryAndFpPanel";
import { DatabaseLookupPanel } from "./components/DatabaseLookupPanel";
import { SettingsAndPatchPanel } from "./components/SettingsAndPatchPanel";
import { LogConsoleDrawer } from "./components/LogConsoleDrawer";

type NavKey =
  | "battle"
  | "support"
  | "connect"
  | "lottery"
  | "fpce"
  | "database"
  | "settings";

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.FC<{ className?: string; strokeWidth?: number }>;
}

const NAV_GROUPS: { index: string; title: string; items: NavItem[] }[] = [
  {
    index: "#1",
    title: "作战编排",
    items: [
      { key: "battle", label: "自动刷本编排", icon: Swords },
      { key: "support", label: "智能助战筛选", icon: Users },
      { key: "connect", label: "模拟器与识图", icon: Smartphone },
    ],
  },
  {
    index: "#2",
    title: "周期工具",
    items: [
      { key: "lottery", label: "摸兔兔无限池", icon: Gift },
      { key: "fpce", label: "搓丸子流水线", icon: Coins },
    ],
  },
  {
    index: "#3",
    title: "资料与系统",
    items: [
      { key: "database", label: "素材与从者库", icon: Compass },
      { key: "settings", label: "设置与更新包", icon: Settings },
    ],
  },
];

export const App: React.FC = () => {
  const { theme, toggleTheme } = useTheme();
  const [activeNav, setActiveNav] = useState<NavKey>("battle");
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [adbStatus, setAdbStatus] = useState<AdbDiscoveryStatus>({
    adbAvailable: false,
    resolvedAdbPath: null,
    candidatePaths: [],
    devices: [],
    activeSerial: null,
  });
  const [gameData, setGameData] = useState<GameDataBundle>({
    servants: [],
    craftEssences: [],
    mysticCodes: [],
    materialDrops: [],
  });
  const [presets, setPresets] = useState<BattlePreset[]>([]);
  const [currentPreset, setCurrentPreset] = useState<BattlePreset | null>(null);
  const [templates, setTemplates] = useState<TemplateMeta[]>([]);
  const [engineStatus, setEngineStatus] = useState<EngineStatusSnapshot>({
    taskType: "Idle",
    paused: false,
    currentWave: 1,
    currentTurn: 1,
    completedRuns: 0,
    targetRuns: 10,
    applesUsed: 0,
    ceDropsCount: 0,
    lotterySpins: 0,
    boxesReset: 0,
    fpTenPulls: 0,
    ceBombBatchesDone: 0,
    lastDetectedScreen: "Unknown",
    currentStepText: "正在初始化引擎...",
    elapsedSeconds: 0,
    activeFrontline: [null, null, null],
  });
  const [logs, setLogs] = useState<EngineLogEntry[]>([]);
  const [logExpanded, setLogExpanded] = useState<boolean>(false);
  const [showSubtitleModal, setShowSubtitleModal] = useState<boolean>(false);
  const mainScrollRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    mainScrollRef.current?.scrollTo({ top: 0 });
  }, [activeNav]);

  const loadAll = useCallback(async () => {
    try {
      setLoadError(null);
      const [cfg, adb, gd, prs, tpls, st, lg] = await Promise.all([
        backend.getSettings(),
        backend.discoverAdbDevices(),
        backend.getStaticGamedata(),
        backend.listPresets(),
        backend.listTemplates(),
        backend.getEngineStatus(),
        backend.getEngineLogs(),
      ]);
      setSettings(cfg);
      setAdbStatus(adb);
      setGameData(gd);
      setPresets(prs);
      setCurrentPreset((prev) => {
        if (prev) {
          const matched = prs.find((p) => p.id === prev.id);
          if (matched) return matched;
        }
        return prs[0] || null;
      });
      setTemplates(tpls);
      setEngineStatus(st);
      setLogs(lg);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  useEffect(() => {
    loadAll();
    let unsubs: Array<() => void> = [];

    backend
      .subscribeEvents(
        (snap) => setEngineStatus(snap),
        (entry) =>
          setLogs((prev) => {
            const next = [...prev, entry];
            return next.length > 400 ? next.slice(next.length - 400) : next;
          })
      )
      .then((fns) => {
        unsubs = fns;
      })
      .catch(() => {
        // ignore subscription error outside Tauri
      });

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [loadAll]);

  const refreshDevices = async () => {
    const adb = await backend.discoverAdbDevices();
    setAdbStatus(adb);
  };

  const handleSaveSettings = async (next: AppSettings) => {
    const saved = await backend.updateSettings(next);
    setSettings(saved);
  };

  const triggerStartFarming = async () => {
    if (!currentPreset || !settings) return;
    if (!settings.subtitleWarningAck) {
      setShowSubtitleModal(true);
      return;
    }
    await backend.savePreset(currentPreset);
    await backend.startBattleFarming(currentPreset);
    setLogExpanded(true);
  };

  const confirmSubtitleAndRun = async () => {
    if (!settings || !currentPreset) return;
    const nextCfg = { ...settings, subtitleWarningAck: true };
    await handleSaveSettings(nextCfg);
    setShowSubtitleModal(false);
    await backend.savePreset(currentPreset);
    await backend.startBattleFarming(currentPreset);
    setLogExpanded(true);
  };

  const handleStartLottery = async (cfg: LotteryConfig) => {
    await backend.startLotteryTask(cfg);
    setLogExpanded(true);
  };

  const handleStartFpCe = async (cfg: FpCeConfig) => {
    await backend.startFpCeTask(cfg);
    setLogExpanded(true);
  };

  if (loadError) {
    return (
      <div className="h-screen w-screen bg-[var(--color-background-body)] flex items-center justify-center p-8">
        <div className="max-w-md w-full hermes-surface p-6 space-y-4">
          <div className="flex items-center gap-2.5 text-[var(--color-text-error)] font-semibold text-sm">
            <AlertCircle className="w-4 h-4 shrink-0" strokeWidth={1.75} />
            初始化后台状态失败
          </div>
          <p className="text-xs text-[var(--color-text-secondary)] font-mono break-all leading-relaxed">
            {loadError}
          </p>
          <Button variant="primary" size="md" label="重新连接" onClick={loadAll} />
        </div>
      </div>
    );
  }

  if (!settings || !currentPreset) {
    return (
      <div className="h-screen w-screen bg-[var(--color-background-body)] flex items-center justify-center">
        <span className="hermes-display text-lg tracking-[0.06em] uppercase text-[var(--color-text-secondary)]">
          PAPERMOON · 正在加载工作台
        </span>
      </div>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-[var(--color-background-body)] text-[var(--color-text-primary)] overflow-hidden hermes-viewport-frame">
      <TopControlBar
        status={engineStatus}
        settings={settings}
        activeSerial={adbStatus.activeSerial}
        presetName={currentPreset.name}
        theme={theme}
        onToggleTheme={toggleTheme}
        onStartFarming={triggerStartFarming}
        onTogglePause={() => backend.togglePauseTask()}
        onStop={() => backend.stopActiveTask()}
        onJumpConnect={() => setActiveNav("connect")}
      />

      <div className="flex-1 flex min-h-0">
        {/* Left Blueprint Micro-Dot Navigation Rail */}
        <aside className="w-[216px] border-r border-[var(--color-border-emphasized)] hermes-dot-rail px-3.5 py-5 flex flex-col justify-between gap-6 shrink-0 overflow-y-auto">
          <nav className="space-y-5" aria-label="主功能导航">
            {NAV_GROUPS.map((group) => (
              <div key={group.title} className="space-y-1">
                <div className="px-2.5 pb-1 hermes-section-label flex items-center gap-1.5 font-mono">
                  <span>{group.index}</span>
                  <span>{group.title}</span>
                </div>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeNav === item.key;
                  return (
                    <button
                      type="button"
                      key={item.key}
                      onClick={() => setActiveNav(item.key)}
                      aria-current={active ? "page" : undefined}
                      className={`w-full h-9 flex items-center justify-between gap-2.5 px-2.5 rounded-[2px] text-left cursor-pointer transition-colors duration-150 ${
                        active
                          ? "bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                          : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-overlay-hover)]"
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon
                          className="w-4 h-4 shrink-0"
                          strokeWidth={active ? 1.85 : 1.45}
                        />
                        <span className="text-[13px] truncate">{item.label}</span>
                      </span>
                      {active && (
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: "var(--hermes-signal)" }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>

          {/* Technical Frontline Roster Plate (Drafting Vellum + Corner Registration Marks) */}
          <div className="hermes-spec-sheet hermes-reg-corners px-3 py-3 space-y-2.5 shrink-0">
            <div className="flex items-center justify-between">
              <span className="hermes-section-label font-mono">FRONTLINE</span>
              <span className="text-[10px] font-mono text-[var(--color-text-disabled)]">
                01-03
              </span>
            </div>
            <div className="hermes-dotted-rule" />
            <div className="space-y-1.5">
              {[0, 1, 2].map((i) => {
                const name =
                  engineStatus.activeFrontline[i] ||
                  currentPreset.party[i]?.servantName ||
                  "未配置";
                return (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-2 text-xs hermes-tabular"
                  >
                    <span className="text-[10px] font-mono text-[var(--color-text-accent)] shrink-0">
                      0{i + 1}
                    </span>
                    <span className="truncate text-[var(--color-text-primary)] font-medium">
                      {name}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Main Archival Print Paper Content Canvas */}
        <main
          ref={mainScrollRef}
          className="flex-1 overflow-y-auto hermes-paper-canvas px-7 lg:px-11 py-7"
        >
          <div className="max-w-[1060px] mx-auto">
            {activeNav === "battle" && (
              <BattlePlannerPanel
                presets={presets}
                currentPreset={currentPreset}
                servants={gameData.servants}
                mysticCodes={gameData.mysticCodes}
                allowSaintQuartzRefill={settings.allowSaintQuartzRefill}
                onChangePreset={setCurrentPreset}
                onSelectPresetId={(id) => {
                  const found = presets.find((p) => p.id === id);
                  if (found) setCurrentPreset(found);
                }}
                onSavePreset={async (preset) => {
                  const list = await backend.savePreset(preset);
                  setPresets(list);
                }}
                onDeletePreset={async (id) => {
                  const list = await backend.deletePreset(id);
                  setPresets(list);
                  if (list[0]) setCurrentPreset(list[0]);
                }}
              />
            )}

            {activeNav === "support" && (
              <SupportConfigPanel
                preset={currentPreset}
                servants={gameData.servants}
                craftEssences={gameData.craftEssences}
                templates={templates}
                onChangePreset={setCurrentPreset}
                onTemplatesChanged={setTemplates}
                onJumpToCropper={() => setActiveNav("connect")}
              />
            )}

            {activeNav === "connect" && (
              <DeviceConnectionPanel
                adbStatus={adbStatus}
                settings={settings}
                onRefreshDevices={refreshDevices}
                onUpdateSettings={handleSaveSettings}
                onTemplateCreated={(tpl) =>
                  setTemplates((prev) => [tpl, ...prev])
                }
              />
            )}

            {activeNav === "lottery" && (
              <ToolsLotteryAndFpPanel
                mode="lottery"
                status={engineStatus}
                onStartLottery={handleStartLottery}
                onStartFpCe={handleStartFpCe}
                onStop={() => backend.stopActiveTask()}
              />
            )}

            {activeNav === "fpce" && (
              <ToolsLotteryAndFpPanel
                mode="fpce"
                status={engineStatus}
                onStartLottery={handleStartLottery}
                onStartFpCe={handleStartFpCe}
                onStop={() => backend.stopActiveTask()}
              />
            )}

            {activeNav === "database" && (
              <DatabaseLookupPanel
                servants={gameData.servants}
                craftEssences={gameData.craftEssences}
                materials={gameData.materialDrops}
                defaultRegion={settings.serverRegion}
                onCatalogSynced={async (region) => {
                  const gd = await backend.getStaticGamedata(region);
                  setGameData(gd);
                }}
              />
            )}

            {activeNav === "settings" && (
              <SettingsAndPatchPanel
                settings={settings}
                onSaveSettings={handleSaveSettings}
                onBundleImported={loadAll}
              />
            )}
          </div>
        </main>
      </div>

      <LogConsoleDrawer
        logs={logs}
        expanded={logExpanded}
        running={engineStatus.taskType !== "Idle" && !engineStatus.paused}
        stepText={engineStatus.currentStepText}
        onToggleExpand={() => setLogExpanded((v) => !v)}
        onClear={async () => {
          await backend.clearEngineLogs();
          setLogs([]);
        }}
      />

      {/* First-Run Battle Subtitle Warning Dialog */}
      {showSubtitleModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-6 backdrop-blur-[2px]"
          style={{ backgroundColor: "var(--color-overlay)" }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="max-w-md w-full hermes-surface p-7 space-y-5"
          >
            <div className="space-y-1.5">
              <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
                启动前确认 · 关闭战斗语音字幕
              </h2>
              <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                游戏内若开启「战斗中语音字幕显示」，底部字幕框可能遮挡前排从者的 NP 能量条，导致宝具充能识别偏差。
              </p>
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              请在战斗菜单右上角确认关闭字幕显示（确认一次后不再重复提示）。
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <Button
                variant="secondary"
                size="md"
                label="稍后检查"
                onClick={() => setShowSubtitleModal(false)}
              />
              <Button
                variant="primary"
                size="md"
                label="已关闭，立即启动"
                onClick={confirmSubtitleAndRun}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
