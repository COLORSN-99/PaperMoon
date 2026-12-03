import React, { useState, useRef } from "react";
import {
  RefreshCw,
  Link2,
  Unlink,
  Camera,
  RotateCw,
  Crop,
  MousePointerClick,
  AlertTriangle,
  Terminal,
} from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { NousStagePlate } from "./NousStagePlate";
import { backend } from "../bridge";
import type {
  AdbDiscoveryStatus,
  AppSettings,
  CapturePreview,
  GameScreenKind,
  ScreenRotation,
  TemplateCategory,
  TemplateMeta,
} from "../types";
import { SCREEN_LABELS } from "../types";

interface DeviceConnectionPanelProps {
  adbStatus: AdbDiscoveryStatus;
  settings: AppSettings;
  onRefreshDevices: () => Promise<void>;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onTemplateCreated: (tpl: TemplateMeta) => void;
}

const MUMU_MAC_PORTS = [
  { label: "MuMu Pro 默认 (16384)", addr: "127.0.0.1:16384" },
  { label: "MuMu 多开 1 (16416)", addr: "127.0.0.1:16416" },
  { label: "MuMu 传统端口 (7555)", addr: "127.0.0.1:7555" },
  { label: "标准 ADB (5555)", addr: "127.0.0.1:5555" },
];

const SANDBOX_SCENES: { label: string; screen: GameScreenKind; wave: number }[] = [
  { label: "助战选择列表", screen: "SupportSelect", wave: 1 },
  { label: "队伍确认界面", screen: "PartyConfirm", wave: 1 },
  { label: "战斗指令 (Wave 1)", screen: "BattleReady", wave: 1 },
  { label: "宝具与色卡选牌", screen: "BattleCardSelect", wave: 1 },
  { label: "掉落结算画面", screen: "BattleResultDrops", wave: 3 },
  { label: "无限池抽奖 (摸兔兔)", screen: "LotteryScreen", wave: 1 },
  { label: "友情池召唤", screen: "FpGachaScreen", wave: 1 },
  { label: "礼装强化 (搓丸子)", screen: "CeEnhanceScreen", wave: 1 },
];

export const DeviceConnectionPanel: React.FC<DeviceConnectionPanelProps> = ({
  adbStatus,
  settings,
  onRefreshDevices,
  onUpdateSettings,
  onTemplateCreated,
}) => {
  const [addressInput, setAddressInput] = useState(
    settings.lastAdbAddress || "127.0.0.1:16384"
  );
  const [connecting, setConnecting] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [preview, setPreview] = useState<CapturePreview | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [canvasMode, setCanvasMode] = useState<"tap" | "crop">("crop");

  // Interactive ROI Cropper state (in normalized 0..1 ratios over preview image)
  const imgContainerRef = useRef<HTMLDivElement | null>(null);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [cropBox, setCropBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState<TemplateCategory>("CraftEssence");

  const handleCapture = async () => {
    setCapturing(true);
    try {
      const snap = await backend.captureLivePreview();
      setPreview(snap);
      setStatusBanner(null);
    } catch (e) {
      setStatusBanner(`抓屏失败：${String(e)}`);
    } finally {
      setCapturing(false);
    }
  };

  const handleConnect = async (addr: string) => {
    setConnecting(true);
    try {
      const msg = await backend.connectAdbDevice(addr);
      setStatusBanner(`连接结果：${msg}`);
      await onRefreshDevices();
      await handleCapture();
    } catch (e) {
      setStatusBanner(`连接异常：${String(e)}`);
    } finally {
      setConnecting(false);
    }
  };

  const handleRotate90 = async () => {
    const order: ScreenRotation[] = ["Deg0", "Deg90", "Deg180", "Deg270"];
    const idx = order.indexOf(settings.screenRotation);
    const nextRot = order[(idx + 1) % order.length];
    await onUpdateSettings({ ...settings, screenRotation: nextRot });
    await handleCapture();
  };

  const getRelativePoint = (ev: React.MouseEvent) => {
    const el = imgContainerRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleMouseDown = async (ev: React.MouseEvent) => {
    if (!preview) return;
    const pt = getRelativePoint(ev);
    if (canvasMode === "tap") {
      const refX = Math.round(pt.x * 1920);
      const refY = Math.round(pt.y * 1080);
      await backend.sendTestTap(refX, refY);
      await handleCapture();
      return;
    }
    setDragStart(pt);
    setCropBox({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const handleMouseMove = (ev: React.MouseEvent) => {
    if (!dragStart || canvasMode !== "crop") return;
    const pt = getRelativePoint(ev);
    setCropBox({
      x: Math.min(dragStart.x, pt.x),
      y: Math.min(dragStart.y, pt.y),
      w: Math.abs(pt.x - dragStart.x),
      h: Math.abs(pt.y - dragStart.y),
    });
  };

  const handleMouseUp = () => {
    setDragStart(null);
  };

  const handleSaveCroppedTemplate = async () => {
    if (!cropBox || cropBox.w < 0.015 || cropBox.h < 0.015) {
      setStatusBanner("请先在游戏画面上按住鼠标框选从者头像或活动礼装图标！");
      return;
    }
    const name =
      tplName.trim() ||
      (tplCategory === "CraftEssence" ? "活动加成礼装" : "目标助战从者");
    try {
      const saved = await backend.cropTemplateFromScreen({
        name,
        category: tplCategory,
        className: null,
        rx: Math.round(cropBox.x * 1920),
        ry: Math.round(cropBox.y * 1080),
        rw: Math.round(cropBox.w * 1920),
        rh: Math.round(cropBox.h * 1080),
      });
      onTemplateCreated(saved);
      setTplName("");
      setCropBox(null);
      setStatusBanner(
        `已保存识图模板「${saved.name}」(${saved.width}×${saved.height})，可在「助战筛选」中直接选用！`
      );
    } catch (e) {
      setStatusBanner(`裁剪保存失败：${String(e)}`);
    }
  };

  const isMockActive = adbStatus.activeSerial === "mock://fgo-sim";

  return (
    <div className="space-y-9">
      {/* LEVEL 1 — Nous Cobalt Vision Reticle Plate */}
      <NousStagePlate
        indexTag="03 // ADB VISION WORKBENCH"
        motif="reticle"
        title={
          <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
            设备连接与识图框选工作台
          </h1>
        }
        subtitle="纯 ADB 内存抓屏与触控注入，Mac 后台挂机完全不抢鼠标焦点，支持画面右转 90° 修正与在线框选模板"
        actions={
          <>
            <button
              type="button"
              className="hermes-plate-ghost"
              onClick={handleRotate90}
            >
              <RotateCw className="w-3.5 h-3.5" strokeWidth={1.6} />
              旋转 ({settings.screenRotation.replace("Deg", "")}°)
            </button>
            <button
              type="button"
              className="hermes-plate-cta"
              disabled={capturing}
              onClick={handleCapture}
            >
              <Camera className="w-3.5 h-3.5" strokeWidth={1.75} />
              {capturing ? "抓屏中..." : "测试抓屏"}
            </button>
          </>
        }
      />

      {/* LEVEL 1 — Primary Live Screen Preview & ROI Cropper Workbench */}
      <section className="hermes-spec-sheet hermes-reg-corners p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
              实时画面与模板框选
            </h2>
            <span className="text-xs text-[var(--color-text-secondary)]">
              {canvasMode === "crop"
                ? "在画面上按住拖拽框选从者头像或活动礼装区域"
                : "点击画面任意坐标直接向设备发送测试触控"}
            </span>
          </div>

          {/* Nous Hardware Crop / Tap Mode Switch */}
          <div className="hermes-hardware-bar">
            <button
              type="button"
              data-active={canvasMode === "crop" ? "true" : "false"}
              onClick={() => setCanvasMode("crop")}
              className="hermes-hardware-tab"
            >
              <Crop className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>框选截模板</span>
            </button>
            <button
              type="button"
              data-active={canvasMode === "tap" ? "true" : "false"}
              onClick={() => {
                setCanvasMode("tap");
                setCropBox(null);
              }}
              className="hermes-hardware-tab"
            >
              <MousePointerClick className="w-3.5 h-3.5" strokeWidth={1.5} />
              点击穿透测试
            </button>
          </div>
        </div>

        {statusBanner && (
          <div className="border-l-2 border-[var(--color-accent)] bg-[var(--color-background-surface)] px-3.5 py-2 text-xs text-[var(--color-text-primary)] hermes-tabular">
            {statusBanner}
          </div>
        )}

        {/* Clean 16:9 Screen Viewport */}
        <div
          ref={imgContainerRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={handleMouseUp}
          className="relative w-full aspect-video rounded-[6px] overflow-hidden bg-[var(--color-background-muted)] hermes-img-frame flex items-center justify-center select-none cursor-crosshair"
        >
          {preview ? (
            <>
              <img
                src={preview.base64Png}
                alt="FGO Live Screen"
                draggable={false}
                className="w-full h-full object-contain pointer-events-none"
              />
              {cropBox && cropBox.w > 0.005 && (
                <div
                  style={{
                    left: `${cropBox.x * 100}%`,
                    top: `${cropBox.y * 100}%`,
                    width: `${cropBox.w * 100}%`,
                    height: `${cropBox.h * 100}%`,
                    boxShadow: "0 0 0 9999px var(--color-overlay)",
                  }}
                  className="absolute border-2 border-[var(--color-accent)] pointer-events-none"
                >
                  <span
                    className={`absolute left-0 px-1.5 py-0.5 rounded-[4px] bg-[var(--color-accent)] text-[var(--color-on-accent)] text-[10px] font-mono font-semibold hermes-tabular whitespace-nowrap ${
                      cropBox.y < 0.08 ? "top-1 left-1" : "-top-6"
                    }`}
                  >
                    {Math.round(cropBox.w * 1920)}×{Math.round(cropBox.h * 1080)} px
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="text-center space-y-2.5 p-8">
              <Terminal
                className="w-7 h-7 text-[var(--color-text-disabled)] mx-auto"
                strokeWidth={1.5}
              />
              <p className="text-xs text-[var(--color-text-secondary)]">
                点击右上角「测试抓屏」即可实时预览当前 FGO 游戏画面并检测分辨率适配
              </p>
            </div>
          )}
        </div>

        {/* Vision Diagnostic Readout Strip — Clean Hairline Grid */}
        {preview && (
          <div className="grid grid-cols-1 md:grid-cols-3 border-t border-b border-[var(--color-border)] divide-y md:divide-y-0 md:divide-x divide-[var(--color-border)] text-xs">
            <div className="py-3 md:pr-4">
              <div className="hermes-section-label">画面状态识图</div>
              <div className="font-medium text-[var(--color-text-primary)] hermes-tabular mt-1">
                {SCREEN_LABELS[preview.detectedScreen]} (Wave {preview.detectedWave})
              </div>
            </div>
            <div className="py-3 md:px-4">
              <div className="hermes-section-label">分辨率与异形屏校准</div>
              <div className="font-mono hermes-tabular text-[var(--color-text-primary)] mt-1">
                {preview.viewport.rawWidth}×{preview.viewport.rawHeight} →{" "}
                <span className="text-[var(--color-text-success)] font-medium">
                  {preview.viewport.isNotchAdapted ? "已居中裁黑边" : "标准 16:9"}
                </span>
              </div>
            </div>
            <div className="py-3 md:pl-4">
              <div className="hermes-section-label">前排 NP 能量条读取</div>
              <div
                className="font-mono hermes-tabular font-medium mt-1"
                style={{ color: "var(--fgo-gold)" }}
              >
                1号 {preview.npBars[0]}% · 2号 {preview.npBars[1]}% · 3号{" "}
                {preview.npBars[2]}%
              </div>
            </div>
          </div>
        )}

        {/* Compact Template Save Bar */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <span className="hermes-section-label shrink-0">保存框选模板</span>
          <select
            value={tplCategory}
            onChange={(e) => setTplCategory(e.target.value as TemplateCategory)}
            className="hermes-field h-9 px-2.5 text-xs cursor-pointer"
          >
            <option value="CraftEssence">活动/加成礼装图标</option>
            <option value="Servant">助战从者头像</option>
          </select>
          <input
            type="text"
            value={tplName}
            onChange={(e) => setTplName(e.target.value)}
            placeholder="模板名称，例如：满破午茶 / 活动加成礼装"
            className="hermes-field flex-1 min-w-[200px] h-9 px-3 text-xs"
          />
          <Button
            variant="secondary"
            size="md"
            label="保存框选模板"
            onClick={handleSaveCroppedTemplate}
          />
        </div>
      </section>

      <Divider />

      {/* LEVEL 1 — ADB Connection Row & Online Device Hairline List */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
            ADB 后台连接与设备列表
          </h2>
          <Button
            variant="ghost"
            size="sm"
            label="刷新设备列表"
            icon={<RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />}
            onClick={onRefreshDevices}
          />
        </div>

        {/* ADB Binary Detection Status Line */}
        {adbStatus.adbAvailable ? (
          <div className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)]">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-success)] shrink-0" />
            <span className="text-[var(--color-text-success)] font-medium shrink-0">
              已就绪 ADB
            </span>
            <code className="font-mono text-[11px] text-[var(--color-text-primary)] truncate">
              {adbStatus.resolvedAdbPath}
            </code>
          </div>
        ) : (
          <div className="border-l-2 border-[var(--color-warning)] pl-3.5 py-1 space-y-1 text-xs">
            <div className="flex items-center gap-1.5 font-medium text-[var(--color-text-warning)]">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
              <span>本机暂未检测到外部 ADB（当前可使用内置 FGO 沙盒演练）</span>
            </div>
            <p className="text-[var(--color-text-secondary)] leading-relaxed">
              连接真实 MuMu模拟器Pro 时，请安装{" "}
              <code className="px-1.5 py-0.5 rounded-[4px] bg-[var(--color-background-muted)] font-mono text-[11px] text-[var(--color-text-primary)]">
                brew install --cask android-platform-tools
              </code>{" "}
              或在「系统设置」填入 MuMu 自带 adb 路径。
            </p>
          </div>
        )}

        {/* Custom IP:Port Connect Row */}
        <div className="flex items-center gap-2.5 max-w-xl">
          <input
            type="text"
            value={addressInput}
            onChange={(e) => setAddressInput(e.target.value)}
            placeholder="输入模拟器地址 如 127.0.0.1:16384"
            className="hermes-field flex-1 h-9 px-3 text-xs font-mono hermes-tabular"
          />
          <Button
            variant="secondary"
            size="md"
            label={connecting ? "连接中..." : "ADB 连接"}
            icon={<Link2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
            isDisabled={connecting}
            onClick={() => handleConnect(addressInput)}
          />
        </div>

        {/* Online Device Hairline List */}
        <div className="space-y-2">
          <div className="hermes-section-label">已识别设备列表</div>
          <div className="border-t border-[var(--color-border)]">
            {adbStatus.devices.map((dev) => {
              const selected = adbStatus.activeSerial === dev.serial;
              return (
                <div
                  key={dev.serial}
                  onClick={async () => {
                    await backend.selectAdbDevice(dev.serial);
                    await onRefreshDevices();
                    await handleCapture();
                  }}
                  className={`hermes-row py-3 px-2.5 flex items-center justify-between gap-3 cursor-pointer ${
                    selected ? "bg-[var(--color-background-surface)]" : ""
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: dev.isMock
                            ? "var(--fgo-gold)"
                            : "var(--color-success)",
                        }}
                      />
                      <span
                        className={`text-xs truncate ${
                          selected
                            ? "font-semibold text-[var(--color-text-accent)]"
                            : "font-medium text-[var(--color-text-primary)]"
                        }`}
                      >
                        {dev.model}
                      </span>
                      {dev.isMock && (
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-[4px] hermes-tag-gold shrink-0">
                          免模拟器体验
                        </span>
                      )}
                      {selected && (
                        <span className="text-[10px] text-[var(--color-text-accent)] shrink-0">
                          当前选中
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--color-text-secondary)] mt-1 flex items-center gap-1.5 hermes-tabular">
                      <span className="font-mono">{dev.serial}</span>
                      <span>·</span>
                      <span className="font-mono">{dev.resolution}</span>
                      <span>·</span>
                      <span className="truncate">{dev.foregroundApp}</span>
                    </div>
                  </div>
                  {!dev.isMock && (
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await backend.disconnectAdbDevice(dev.serial);
                        await onRefreshDevices();
                      }}
                      className="p-1.5 rounded-[4px] text-[var(--color-text-secondary)] hover:bg-[var(--color-error-muted)] hover:text-[var(--color-text-error)] transition-colors cursor-pointer shrink-0"
                      title="断开此设备"
                      aria-label="断开此设备"
                    >
                      <Unlink className="w-3.5 h-3.5" strokeWidth={1.5} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <Divider />

      {/* LEVEL 2 — MuMu Quick Port Presets & Optional Sandbox Scene Switcher */}
      <div className="space-y-5">
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <div className="flex items-center gap-3 text-left">
              <span className="hermes-display text-lg font-medium text-[var(--color-text-primary)]">
                MuMu 快捷端口预设
              </span>
              <span className="text-xs text-[var(--color-text-secondary)]">
                macOS MuMu模拟器Pro 常用端口一键直连
              </span>
            </div>
          }
        >
          <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t border-b border-[var(--color-border)] divide-y sm:divide-y-0 sm:divide-x divide-[var(--color-border)]">
            {MUMU_MAC_PORTS.map((p) => {
              const isActiveAddr = addressInput === p.addr;
              return (
                <button
                  key={p.addr}
                  type="button"
                  onClick={() => {
                    setAddressInput(p.addr);
                    handleConnect(p.addr);
                  }}
                  disabled={connecting}
                  className={`px-3.5 py-3 text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    isActiveAddr
                      ? "bg-[var(--color-background-surface)]"
                      : "hover:bg-[var(--color-overlay-hover)]"
                  }`}
                >
                  <div
                    className={`text-xs truncate ${
                      isActiveAddr
                        ? "font-semibold text-[var(--color-text-accent)]"
                        : "font-medium text-[var(--color-text-primary)]"
                    }`}
                  >
                    {p.label}
                  </div>
                  <div className="text-[11px] font-mono hermes-tabular text-[var(--color-text-secondary)] mt-0.5">
                    {p.addr}
                  </div>
                </button>
              );
            })}
          </div>
        </Collapsible>

        {isMockActive && (
          <>
            <Divider />
            <Collapsible
              defaultIsOpen={false}
              trigger={
                <div className="flex items-center gap-3 text-left">
                  <span className="hermes-display text-lg font-medium text-[var(--color-text-primary)]">
                    内置 FGO 沙盒场景切换器
                  </span>
                  <span className="text-xs text-[var(--color-text-secondary)]">
                    测试识图、裁剪模板与刷本全流程
                  </span>
                </div>
              }
            >
              <div className="pt-4 grid grid-cols-2 md:grid-cols-4 gap-2">
                {SANDBOX_SCENES.map((sc) => (
                  <button
                    key={sc.label}
                    type="button"
                    onClick={async () => {
                      await backend.setMockSimulatorScene(sc.screen, sc.wave);
                      await handleCapture();
                    }}
                    className="h-9 px-3 rounded-[6px] border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] hover:border-[var(--color-accent)] hover:text-[var(--color-text-accent)] text-xs font-medium text-[var(--color-text-primary)] text-left truncate hermes-pressable"
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </Collapsible>
          </>
        )}
      </div>
    </div>
  );
};
