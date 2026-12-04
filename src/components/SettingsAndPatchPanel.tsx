import React, { useState, useEffect } from "react";
import { PackagePlus, Download, Save, ShieldCheck, Lock } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Switch } from "@astryxdesign/core/Switch";
import { NousStagePlate } from "./NousStagePlate";
import { backend } from "../bridge";
import type { AppSettings, ScreenRotation, ServerRegion } from "../types";

interface SettingsAndPatchPanelProps {
  settings: AppSettings;
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onBundleImported: () => Promise<void>;
}

const CORE_SWITCHES = [
  {
    key: "notchAdaptation" as const,
    label: "异形屏与黑边自动适配",
    description: "非 1920×1080 屏幕自动识别左右黑边并居中映射 16:9 坐标",
  },
  {
    key: "autoSetSpeed" as const,
    label: "首次进本自动开启二倍速",
    description: "若进本反复误点战斗菜单可关闭此项并在游戏内手动固定倍速",
  },
  {
    key: "autoReconnect" as const,
    label: "伪断线自动重连（通信重试）",
    description: "自动点击网络波动时的重试按钮，保障通宵挂机不断连",
  },
  {
    key: "autoRestartOnCrash" as const,
    label: "游戏闪退自动重启进程",
    description: "通过 ADB 检测 FGO 进程存活状态，异常退出时自动拉起",
  },
];

const ADVANCED_SWITCHES = [
  {
    key: "antiDetectJitter" as const,
    label: "拟人化随机坐标偏移 (±3px)",
    description: "每次点击注入微小像素抖动，避免固定单像素机械连点特征",
  },
  {
    key: "clearRemainingAp" as const,
    label: "全局默认清空最后一管体力",
    description: "完成计划次数后自动耗尽剩余自然体力",
  },
];

export const SettingsAndPatchPanel: React.FC<SettingsAndPatchPanelProps> = ({
  settings,
  onSaveSettings,
  onBundleImported,
}) => {
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [banner, setBanner] = useState<{
    text: string;
    error?: boolean;
  } | null>(null);
  const [draggingZip, setDraggingZip] = useState(false);
  const [confirmingSqUnlock, setConfirmingSqUnlock] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const showBanner = (text: string, error = false, autoClear = false) => {
    setBanner({ text, error });
    if (autoClear) {
      setTimeout(() => setBanner(null), 2500);
    }
  };

  const handleSave = async () => {
    await onSaveSettings(draft);
    showBanner("全局系统参数已保存生效！", false, true);
  };

  const handleExportZip = async () => {
    try {
      const b64 = await backend.exportPatchBundle();
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const blob = new Blob([bytes], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `PaperMoon_Bundle_${new Date()
        .toISOString()
        .slice(0, 10)}.zip`;
      a.click();
      URL.revokeObjectURL(url);
      showBanner("已成功导出预设与礼装模板压缩包！");
    } catch (e) {
      showBanner(`导出压缩包失败：${String(e)}`, true);
    }
  };

  const processZipFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const msg = await backend.importPatchBundle(String(reader.result));
        await onBundleImported();
        showBanner(msg);
      } catch (e) {
        showBanner(`补丁压缩包安装失败：${String(e)}`, true);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-9">
      {/* Nous Cobalt Runtime & Patch Plate */}
      <NousStagePlate
        indexTag="07 // RUNTIME & PATCHES"
        motif="grid"
        title={
          <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
            PaperMoon 运行参数与底层适配
          </h1>
        }
        subtitle="配置异形屏裁剪、首次调速、操作间隔、助战滑块及断线重连等底层运行参数"
        actions={
          <button
            type="button"
            className="hermes-plate-cta"
            onClick={handleSave}
          >
            <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
            保存参数
          </button>
        }
      >
        {banner && (
          <div className="inline-flex items-center gap-2 text-xs font-mono py-1.5 px-3 bg-black/25 border border-white/25 text-white">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor: banner.error ? "#ff8787" : "var(--hermes-signal)",
              }}
            />
            {banner.text}
          </div>
        )}
      </NousStagePlate>

      {/* LEVEL 1 — Core Server, Screen Rotation & 4 Essential Switches */}
      <section className="space-y-7">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="block hermes-section-label">目标游戏服务器</label>
            <select
              value={draft.serverRegion}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  serverRegion: e.target.value as ServerRegion,
                })
              }
              className="hermes-field w-full h-9 px-3 text-xs cursor-pointer"
            >
              <option value="CN">国服（简中服 com.bilibili.fatego）</option>
              <option value="JP">日服（JP com.aniplex.fategrandorder）</option>
              <option value="TW">繁中服（TW tw.com.komoe.fgomycard）</option>
            </select>
          </div>

          <div className="space-y-2">
            <label className="block hermes-section-label">
              截屏画面旋转修正（右转90°兼容）
            </label>
            <select
              value={draft.screenRotation}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  screenRotation: e.target.value as ScreenRotation,
                })
              }
              className="hermes-field w-full h-9 px-3 text-xs cursor-pointer"
            >
              <option value="Deg0">0° 标准横屏（默认）</option>
              <option value="Deg90">右转 90°（修复部分模拟器竖屏流）</option>
              <option value="Deg180">旋转 180°</option>
              <option value="Deg270">左转 270°</option>
            </select>
          </div>
        </div>

        {/* 4 Essential Astryx Switch Rows (Hairline separated, zero card wrappers) */}
        <div className="border-t border-[var(--color-border)]">
          {CORE_SWITCHES.map((item) => (
            <div key={item.key} className="hermes-row py-3.5 px-1">
              <Switch
                label={item.label}
                description={item.description}
                labelPosition="start"
                labelSpacing="spread"
                width="100%"
                value={draft[item.key]}
                onChange={(checked) =>
                  setDraft({ ...draft, [item.key]: checked })
                }
              />
            </div>
          ))}
          <div className="hermes-row py-3.5 px-1 space-y-2.5">
            <Switch
              label="允许自动消耗圣晶石恢复体力（默认锁定）"
              description="关闭时引擎绝对禁止点击圣晶石回体，即使脚本勾选圣晶石也会自动跳过并暂停"
              labelPosition="start"
              labelSpacing="spread"
              width="100%"
              value={draft.allowSaintQuartzRefill}
              onChange={(checked) => {
                if (checked) {
                  setConfirmingSqUnlock(true);
                } else {
                  setConfirmingSqUnlock(false);
                  setDraft({ ...draft, allowSaintQuartzRefill: false });
                }
              }}
            />
            {confirmingSqUnlock && !draft.allowSaintQuartzRefill && (
              <div className="rounded-[4px] border border-[var(--color-error)] bg-[var(--color-error-muted)] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 text-[var(--color-text-error)]">
                  <Lock className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                  <span>
                    二次确认：解锁后若脚本勾选「圣晶石」，体力耗尽且无可用苹果时将消耗圣晶石回体。
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="sm"
                    label="保持锁定"
                    onClick={() => setConfirmingSqUnlock(false)}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    label="确认解锁"
                    onClick={() => {
                      setDraft({ ...draft, allowSaintQuartzRefill: true });
                      setConfirmingSqUnlock(false);
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* LEVEL 2 — Advanced Engine Tuning & Subtitle Advisory */}
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <span className="text-xs font-medium text-[var(--color-text-secondary)]">
              高级底层调优（操作间隔 / 助战滑块微调 / 自定义 ADB 路径 / 战斗字幕避坑说明）
            </span>
          }
        >
          <div className="pt-5 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  技能操作间隔 (ms，配置低防漏点可调大)
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  step={50}
                  value={draft.actionDelayMs}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      actionDelayMs: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  助战列表下滑起点微调 (px)
                </label>
                <input
                  type="number"
                  min={-200}
                  max={120}
                  value={draft.supportScrollAdjust}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      supportScrollAdjust: Number(e.target.value) || 0,
                    })
                  }
                  className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  自定义 ADB 可执行文件路径（留空则自动探测 MuMu Pro / BlueStacks / Homebrew）
                </label>
                <input
                  type="text"
                  value={draft.customAdbPath}
                  onChange={(e) =>
                    setDraft({ ...draft, customAdbPath: e.target.value })
                  }
                  placeholder="例如：/opt/homebrew/bin/adb 或 /Applications/MuMuPlayer.app/.../adb"
                  className="hermes-field w-full h-9 px-3 text-xs font-mono"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[var(--color-text-secondary)]">
                  图鉴同步可选 HTTP / SOCKS5 代理（留空默认直连或跟随系统代理）
                </label>
                <input
                  type="text"
                  value={draft.httpProxy}
                  onChange={(e) =>
                    setDraft({ ...draft, httpProxy: e.target.value })
                  }
                  placeholder="例如：http://127.0.0.1:7890 或 socks5://127.0.0.1:1080"
                  className="hermes-field w-full h-9 px-3 text-xs font-mono"
                />
              </div>
            </div>

            <div className="border-t border-[var(--color-border)]">
              {ADVANCED_SWITCHES.map((item) => (
                <div key={item.key} className="hermes-row py-3.5 px-1">
                  <Switch
                    label={item.label}
                    description={item.description}
                    labelPosition="start"
                    labelSpacing="spread"
                    width="100%"
                    value={draft[item.key]}
                    onChange={(checked) =>
                      setDraft({ ...draft, [item.key]: checked })
                    }
                  />
                </div>
              ))}
            </div>

            <div className="rounded-[6px] bg-[var(--color-background-muted)] px-4 py-3.5 space-y-1.5 text-xs leading-relaxed">
              <div className="font-semibold text-[var(--color-text-primary)] flex items-center gap-2">
                <ShieldCheck
                  className="w-4 h-4 text-[var(--color-text-success)] shrink-0"
                  strokeWidth={1.6}
                />
                战斗字幕与 NP 识图避坑说明
              </div>
              <p className="text-[var(--color-text-secondary)]">
                FGO 开启「战斗语音字幕」时，底部字幕框可能遮挡从者 NP
                能量条导致宝具识图误判。首次刷本前建议在游戏内战斗菜单中关闭字幕显示。
              </p>
            </div>
          </div>
        </Collapsible>
      </section>

      <Divider />

      {/* Section 2 — Patch & Configuration Bundle Management (.zip) */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <span className="hermes-section-label">免解压导入与备份</span>
            <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
              补丁与配置包管理（.zip）
            </h2>
            <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
              支持将活动礼装模板与队伍预设 .zip
              压缩包直接拖入安装，无需手动解压覆盖
            </p>
          </div>

          <div className="shrink-0">
            <Button
              variant="secondary"
              size="md"
              label="导出全部预设与模板 (.zip)"
              icon={<Download className="w-3.5 h-3.5" strokeWidth={1.65} />}
              onClick={handleExportZip}
            />
          </div>
        </div>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDraggingZip(true);
          }}
          onDragLeave={() => setDraggingZip(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingZip(false);
            const file = e.dataTransfer.files?.[0];
            if (file) processZipFile(file);
          }}
          className={`block rounded-[8px] border border-dashed py-10 px-6 text-center transition-colors cursor-pointer ${
            draggingZip
              ? "border-[var(--color-accent)] bg-[var(--color-accent-muted)]"
              : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] hover:border-[var(--color-accent)] hover:bg-[var(--color-overlay-hover)]"
          }`}
        >
          <PackagePlus
            className={`w-7 h-7 mx-auto mb-3 transition-colors ${
              draggingZip
                ? "text-[var(--color-text-accent)]"
                : "text-[var(--color-text-secondary)]"
            }`}
            strokeWidth={1.4}
          />
          <div className="text-sm font-medium text-[var(--color-text-primary)]">
            点击选择或直接将 .zip 更新包拖入此处安装
          </div>
          <p className="text-xs text-[var(--color-text-secondary)] mt-1">
            切记无需解压！自动合并其中包含的刷本预设与活动礼装识图模板
          </p>
          <input
            type="file"
            accept=".zip,application/zip"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) processZipFile(file);
              e.target.value = "";
            }}
            className="hidden"
          />
        </label>
      </section>
    </div>
  );
};
