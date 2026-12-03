import React, { useState } from "react";
import { Coins, Layers, Play, Square, ShieldAlert } from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Switch } from "@astryxdesign/core/Switch";
import { NousStagePlate } from "./NousStagePlate";
import type {
  EngineStatusSnapshot,
  FpCeConfig,
  LotteryConfig,
} from "../types";

interface ToolsLotteryAndFpPanelProps {
  mode: "lottery" | "fpce";
  status: EngineStatusSnapshot;
  onStartLottery: (cfg: LotteryConfig) => Promise<void>;
  onStartFpCe: (cfg: FpCeConfig) => Promise<void>;
  onStop: () => Promise<void>;
}

export const ToolsLotteryAndFpPanel: React.FC<ToolsLotteryAndFpPanelProps> = ({
  mode,
  status,
  onStartLottery,
  onStartFpCe,
  onStop,
}) => {
  const [lotteryCfg, setLotteryCfg] = useState<LotteryConfig>({
    targetBoxes: 20,
    spinsPerClick: 100,
    resetOnGrandPrize: false,
    stopOnPresentBoxFull: true,
    autoCleanPresentBox: false,
  });

  const [fpCeCfg, setFpCeCfg] = useState<FpCeConfig>({
    mode: "FpGacha",
    targetTenPulls: 50,
    stopOnWarehouseFull: true,
    ceBombBatches: 15,
    swipeRowsCount: 4,
  });

  const isRunning = status.taskType !== "Idle";

  if (mode === "lottery") {
    return (
      <div className="space-y-8">
        {/* LEVEL 1 — Nous Cobalt Orbital Engraving Plate */}
        <NousStagePlate
          indexTag="04 // LOTTERY ENGINE"
          motif="orbital"
          title={
            <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
              摸兔兔 · 无限池自动搬箱
            </h1>
          }
          subtitle="在游戏中进入活动无限池兑换界面后点击启动，自动高速连点十连/百连、识别空池重置并监控礼物盒容量"
          actions={
            !isRunning ? (
              <button
                type="button"
                className="hermes-plate-cta"
                onClick={() => onStartLottery(lotteryCfg)}
              >
                <Play className="w-3.5 h-3.5 fill-current" strokeWidth={1.75} />
                启动「摸兔兔」无限池连抽
              </button>
            ) : (
              <Button
                variant="destructive"
                size="md"
                label="停止当前任务"
                icon={<Square className="w-3.5 h-3.5 fill-current" strokeWidth={1.65} />}
                onClick={onStop}
              />
            )
          }
        />

        {/* LEVEL 1 — Drafting Vellum KPI Spec Plate */}
        <section className="hermes-spec-sheet hermes-reg-corners grid grid-cols-2 divide-x divide-[var(--color-border)]">
          <div className="p-5 space-y-1">
            <div className="hermes-section-label font-mono">01 // 累计抽取物资件数</div>
            <div className="hermes-display text-3xl font-normal text-[var(--color-text-primary)] hermes-tabular">
              {status.lotterySpins}
            </div>
          </div>
          <div className="p-5 space-y-1">
            <div className="hermes-section-label font-mono">02 // 已搬空重置奖池数</div>
            <div className="hermes-display text-3xl font-normal text-[var(--color-text-accent)] hermes-tabular">
              {status.boxesReset}{" "}
              <span className="text-xs font-sans font-normal text-[var(--color-text-secondary)]">
                池
              </span>
            </div>
          </div>
        </section>

        {/* LEVEL 1 — Clean Form Fields + Astryx Switches */}
        <section className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-2xl">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                计划搬空池数 (0=抽光全部奖券)
              </label>
              <input
                type="number"
                min={0}
                max={999}
                value={lotteryCfg.targetBoxes}
                onChange={(e) =>
                  setLotteryCfg({
                    ...lotteryCfg,
                    targetBoxes: Math.max(0, Number(e.target.value) || 0),
                  })
                }
                className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                当前活动单次抽奖档位
              </label>
              <select
                value={lotteryCfg.spinsPerClick}
                onChange={(e) =>
                  setLotteryCfg({
                    ...lotteryCfg,
                    spinsPerClick: Number(e.target.value),
                  })
                }
                className="hermes-field w-full h-9 px-3 text-xs hermes-tabular cursor-pointer"
              >
                <option value={100}>100 连抽（前10池后开启百连）</option>
                <option value={10}>10 连抽（前10池常规档位）</option>
              </select>
            </div>
          </div>

          <Divider />

          <div className="space-y-4 max-w-2xl">
            <Switch
              label="前 10 池抽到大奖（礼装/结晶）立即重置奖池"
              description="未勾选时默认搬空整池 300 件物资后再点击右上角重置奖池（无限池推荐不勾选）"
              value={lotteryCfg.resetOnGrandPrize}
              onChange={(checked) =>
                setLotteryCfg({
                  ...lotteryCfg,
                  resetOnGrandPrize: checked,
                })
              }
            />

            <Switch
              label="礼物盒满仓（350/400件）智能停机防空转保护"
              description="识图检测到礼物盒或种火仓库爆仓弹窗时立即暂停，避免无效连点"
              value={lotteryCfg.stopOnPresentBoxFull}
              onChange={(checked) =>
                setLotteryCfg({
                  ...lotteryCfg,
                  stopOnPresentBoxFull: checked,
                })
              }
            />
          </div>
        </section>

        <Divider />

        {/* LEVEL 2 — Usage Notes */}
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <span className="text-xs text-[var(--color-text-secondary)]">
              使用提示与礼物盒清理建议
            </span>
          }
        >
          <div className="pt-4 space-y-2 border-l-2 border-[var(--fgo-gold)] pl-3.5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
            <p>
              1. 进入游戏活动商店的「奖池兑换」页面，确保抽卡按钮处于可见位置。
            </p>
            <p>
              2. 建议提前在礼物盒筛选中清理掉 1~3 星散装银种火，留足金种火堆叠空间。
            </p>
          </div>
        </Collapsible>
      </div>
    );
  }

  // Mode: FP Gacha & CE Bomb ("搓丸子")
  return (
    <div className="space-y-8">
      {/* LEVEL 1 — Nous Cobalt Orbital Engraving Plate */}
      <NousStagePlate
        indexTag="05 // FP & CE PIPELINE"
        motif="orbital"
        title={
          <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
            友情池连抽与礼装搓丸子
          </h1>
        }
        subtitle={
          fpCeCfg.mode === "FpGacha"
            ? "停留在友情池召唤或十连结算「继续十连召唤」界面即可启动，自动点击确认并双点快速跳过召唤动画"
            : "利用 FGO 强化界面长按拖拽连选机制，自动框选整屏 1★~2★ 狗粮礼装喂入基底丸子并跳过强化演出"
        }
        actions={
          !isRunning ? (
            <button
              type="button"
              className="hermes-plate-cta"
              onClick={() => onStartFpCe(fpCeCfg)}
            >
              <Play className="w-3.5 h-3.5 fill-current" strokeWidth={1.75} />
              {fpCeCfg.mode === "FpGacha"
                ? "开始自动连抽友情池"
                : "开始自动合成礼装丸子"}
            </button>
          ) : (
            <Button
              variant="destructive"
              size="md"
              label="停止当前任务"
              icon={<Square className="w-3.5 h-3.5 fill-current" strokeWidth={1.65} />}
              onClick={onStop}
            />
          )
        }
      />

      {/* LEVEL 1 — Nous Hardware Mode Switcher */}
      <div className="hermes-hardware-bar max-w-2xl" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={fpCeCfg.mode === "FpGacha"}
          data-active={fpCeCfg.mode === "FpGacha" ? "true" : "false"}
          onClick={() => setFpCeCfg({ ...fpCeCfg, mode: "FpGacha" })}
          className="hermes-hardware-tab"
        >
          <Coins className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>MODE 01 · 友情池十连</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={fpCeCfg.mode === "CeBomb"}
          data-active={fpCeCfg.mode === "CeBomb" ? "true" : "false"}
          onClick={() => setFpCeCfg({ ...fpCeCfg, mode: "CeBomb" })}
          className="hermes-hardware-tab"
        >
          <Layers className="w-3.5 h-3.5" strokeWidth={1.6} />
          <span>MODE 02 · 礼装搓丸子 (CE BOMB)</span>
        </button>
      </div>

      {/* LEVEL 1 — Drafting Vellum KPI Spec Plate */}
      <section className="hermes-spec-sheet hermes-reg-corners grid grid-cols-2 divide-x divide-[var(--color-border)]">
        <div className="p-5 space-y-1">
          <div className="hermes-section-label font-mono">01 // 已完成友情十连</div>
          <div className="hermes-display text-3xl font-normal text-[var(--color-text-primary)] hermes-tabular">
            {status.fpTenPulls}{" "}
            <span className="text-xs font-sans font-normal text-[var(--color-text-secondary)]">
              次
            </span>
          </div>
        </div>
        <div className="p-5 space-y-1">
          <div className="hermes-section-label font-mono">02 // 已完成丸子吞噬批次</div>
          <div className="hermes-display text-3xl font-normal text-[var(--color-text-accent)] hermes-tabular">
            {status.ceBombBatchesDone}{" "}
            <span className="text-xs font-sans font-normal text-[var(--color-text-secondary)]">
              批
            </span>
          </div>
        </div>
      </section>

      {/* LEVEL 1 — Active Mode Parameters */}
      <section className="space-y-6">
        {fpCeCfg.mode === "FpGacha" ? (
          <>
            <div className="space-y-1">
              <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
                友情池自动十连召唤
              </h2>
              <p className="text-xs text-[var(--color-text-secondary)]">
                适用于刷圣杯铸造硬币、礼装狗粮、诺克娜蕾与小安
              </p>
            </div>

            <div className="space-y-5 max-w-2xl">
              <div className="space-y-1.5 max-w-xs">
                <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                  计划抽取十连次数 (50次 = 10万友情点)
                </label>
                <input
                  type="number"
                  min={1}
                  max={5000}
                  value={fpCeCfg.targetTenPulls}
                  onChange={(e) =>
                    setFpCeCfg({
                      ...fpCeCfg,
                      targetTenPulls: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
                />
              </div>

              <Switch
                label="从者/礼装爆仓自动停机"
                description="检测到从者或概念礼装仓库满仓提示时立即停止抽卡"
                value={fpCeCfg.stopOnWarehouseFull}
                onChange={(checked) =>
                  setFpCeCfg({
                    ...fpCeCfg,
                    stopOnWarehouseFull: checked,
                  })
                }
              />
            </div>
          </>
        ) : (
          <>
            <div className="space-y-1">
              <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
                古法搓丸子自动化 — 概念礼装狗粮框选吞噬
              </h2>
              <p className="text-xs text-[var(--color-text-secondary)]">
                按预设行数连续拖拽选取低星礼装狗粮喂入基底礼装
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 max-w-2xl">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                  连续吞噬强化轮数（每轮最高 20 张）
                </label>
                <input
                  type="number"
                  min={1}
                  max={200}
                  value={fpCeCfg.ceBombBatches}
                  onChange={(e) =>
                    setFpCeCfg({
                      ...fpCeCfg,
                      ceBombBatches: Math.max(1, Number(e.target.value) || 1),
                    })
                  }
                  className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                  单轮自动拖拽框选行数 (1~4行)
                </label>
                <select
                  value={fpCeCfg.swipeRowsCount}
                  onChange={(e) =>
                    setFpCeCfg({
                      ...fpCeCfg,
                      swipeRowsCount: Number(e.target.value),
                    })
                  }
                  className="hermes-field w-full h-9 px-3 text-xs hermes-tabular cursor-pointer"
                >
                  <option value={3}>每次拖拽 3 行 (约20张)</option>
                  <option value={4}>每次拖拽 4 行 (整屏拉满)</option>
                  <option value={2}>每次拖拽 2 行 (保守防误选)</option>
                </select>
              </div>
            </div>
          </>
        )}
      </section>

      <Divider />

      {/* LEVEL 2 — Safety Checklist */}
      <Collapsible
        defaultIsOpen={false}
        trigger={
          <span className="flex items-center gap-2 text-xs text-[var(--color-text-warning)] font-medium">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
            搓丸子安全前置检查与防误吃说明
          </span>
        }
      >
        <div className="pt-4 space-y-2 border-l-2 border-[var(--color-error)] pl-3.5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
          <p className="text-[var(--color-text-primary)]">
            1. 请务必在游戏内开启「抽卡自动锁定 4★/5★ 概念礼装」，并在筛选器中勾选
            <strong
              className="font-semibold"
              style={{ color: "var(--fgo-gold)" }}
            >
              仅显示 1★~2★ 礼装
            </strong>
            ！
          </p>
          <p className="text-[var(--color-text-primary)]">
            2. 进入「强化 → 概念礼装强化」，预先放入一张满破 Lv.1 一星基底礼装后点击启动。
          </p>
        </div>
      </Collapsible>
    </div>
  );
};
