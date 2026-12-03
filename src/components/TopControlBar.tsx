import React from "react";
import { Play, Pause, Square, Sun, Moon } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import type { AppSettings, EngineStatusSnapshot } from "../types";
import { SCREEN_LABELS } from "../types";
import type { ThemeMode } from "../theme";

interface TopControlBarProps {
  status: EngineStatusSnapshot;
  settings: AppSettings;
  activeSerial: string | null;
  presetName: string;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onStartFarming: () => void;
  onTogglePause: () => void;
  onStop: () => void;
  onJumpConnect: () => void;
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const TopControlBar: React.FC<TopControlBarProps> = ({
  status,
  settings,
  activeSerial,
  presetName,
  theme,
  onToggleTheme,
  onStartFarming,
  onTogglePause,
  onStop,
  onJumpConnect,
}) => {
  const isRunning = status.taskType !== "Idle";
  const isMock = activeSerial === "mock://fgo-sim";

  const regionLabel =
    settings.serverRegion === "CN"
      ? "CN"
      : settings.serverRegion === "JP"
      ? "JP"
      : "TW";

  const stateLabel =
    status.paused
      ? "已暂停"
      : status.taskType === "BattleFarming"
      ? "周回执行中"
      : status.taskType === "Lottery"
      ? "无限池连抽中"
      : status.taskType === "FpGacha"
      ? "友情池连抽中"
      : status.taskType === "CeBomb"
      ? "礼装合成中"
      : "待命";

  return (
    <header className="h-14 border-b border-[var(--color-border-emphasized)] bg-[var(--color-background-card)] px-5 flex items-center justify-between gap-5 shrink-0">
      {/* Left: Nous Architectural Wordmark + Drafting Crosshair Emblem */}
      <div className="flex items-center gap-3.5 min-w-0">
        <div className="flex items-center gap-2.5 shrink-0">
          <svg
            aria-hidden="true"
            viewBox="0 0 22 22"
            fill="none"
            className="w-5 h-5 shrink-0 text-[var(--color-text-accent)]"
          >
            <rect x="2" y="2" width="18" height="18" stroke="currentColor" strokeWidth="1.4" />
            <circle cx="11" cy="11" r="4.5" stroke="currentColor" strokeWidth="1.2" />
            <line x1="11" y1="0.5" x2="11" y2="21.5" stroke="currentColor" strokeWidth="1" strokeOpacity="0.6" />
            <line x1="0.5" y1="11" x2="21.5" y2="11" stroke="currentColor" strokeWidth="1" strokeOpacity="0.6" />
          </svg>
          <span className="hermes-display text-[21px] font-normal tracking-[0.06em] uppercase text-[var(--color-text-primary)] leading-none">
            PAPERMOON
          </span>
          <span className="px-1.5 py-0.5 rounded-[2px] border border-[var(--color-border-emphasized)] bg-[var(--color-accent-muted)] text-[10px] font-mono font-semibold tracking-[0.12em] text-[var(--color-text-accent)] uppercase leading-none">
            {regionLabel}
          </span>
        </div>

        <span
          aria-hidden="true"
          className="h-3.5 w-px bg-[var(--color-border-emphasized)] hidden lg:block shrink-0"
        />

        <span className="hidden lg:block text-xs font-mono text-[var(--color-text-secondary)] truncate max-w-[220px]">
          {presetName}
        </span>
      </div>

      {/* Center: Quiet Editorial Telemetry Strip */}
      <div className="hidden md:flex items-center gap-4 text-xs text-[var(--color-text-secondary)] hermes-tabular min-w-0">
        <button
          type="button"
          onClick={onJumpConnect}
          className="flex items-center gap-2 hover:text-[var(--color-text-primary)] transition-colors cursor-pointer shrink-0"
          title="管理 ADB 模拟器连接"
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{
              backgroundColor: activeSerial
                ? isMock
                  ? "var(--fgo-gold)"
                  : "var(--color-success)"
                : "var(--color-error)",
            }}
          />
          <span className="truncate max-w-[140px]">
            {activeSerial
              ? isMock
                ? "内置沙盒"
                : activeSerial
              : "未连接设备"}
          </span>
        </button>

        <span aria-hidden="true" className="text-[var(--color-border-emphasized)]">
          /
        </span>

        <span
          className="font-medium shrink-0"
          style={{
            color: isRunning
              ? status.paused
                ? "var(--fgo-gold)"
                : "var(--color-text-accent)"
              : "var(--color-text-primary)",
          }}
        >
          {stateLabel}
        </span>

        <span className="shrink-0">
          Wave <strong className="text-[var(--color-text-primary)] font-semibold">{status.currentWave}</strong>/3
        </span>

        <span className="hidden xl:inline text-[var(--color-text-secondary)] truncate max-w-[120px]">
          {SCREEN_LABELS[status.lastDetectedScreen]}
        </span>

        <span aria-hidden="true" className="text-[var(--color-border-emphasized)]">
          /
        </span>

        <span className="shrink-0" title="周回次数 / 苹果 / 掉落 / 耗时">
          <strong className="text-[var(--color-text-primary)] font-semibold">
            {status.completedRuns}
          </strong>
          /{status.targetRuns === 0 ? "∞" : status.targetRuns} 轮 ·{" "}
          {status.applesUsed} 果 · {status.ceDropsCount} 礼装 ·{" "}
          <span className="font-mono text-[11px]">
            {formatDuration(status.elapsedSeconds)}
          </span>
        </span>
      </div>

      {/* Right: Primary Cobalt Action + Signature Nous Corner Page-Fold Toggle */}
      <div className="flex items-center gap-3 shrink-0">
        {!isRunning ? (
          <Button
            variant="primary"
            size="md"
            label="启动刷本"
            isDisabled={!activeSerial}
            icon={<Play className="w-3.5 h-3.5 fill-current" />}
            onClick={onStartFarming}
          />
        ) : (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="md"
              label={status.paused ? "继续" : "暂停"}
              icon={<Pause className="w-3.5 h-3.5" strokeWidth={1.65} />}
              onClick={onTogglePause}
            />
            <Button
              variant="destructive"
              size="md"
              label="停止"
              icon={<Square className="w-3 h-3 fill-current" />}
              onClick={onStop}
            />
          </div>
        )}

        <button
          type="button"
          onClick={onToggleTheme}
          className="hermes-corner-fold flex items-end justify-start p-1 shrink-0"
          title={
            theme === "light"
              ? "折页切换：深色（午夜钴蓝）"
              : "折页切换：浅色（克莱因纸白）"
          }
          aria-label={theme === "light" ? "切换深色主题" : "切换浅色主题"}
        >
          {theme === "light" ? (
            <Moon className="w-3 h-3 text-[var(--color-text-accent)]" strokeWidth={1.75} />
          ) : (
            <Sun className="w-3 h-3 text-[var(--hermes-signal)]" strokeWidth={1.75} />
          )}
        </button>
      </div>
    </header>
  );
};
