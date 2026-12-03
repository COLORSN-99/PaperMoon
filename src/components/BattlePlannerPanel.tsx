import React, { useState, useMemo, useRef } from "react";
import {
  Plus,
  Save,
  Trash2,
  Copy,
  Download,
  Upload,
  ArrowUp,
  ArrowDown,
  ArrowLeftRight,
  Search,
  MoreHorizontal,
  SlidersHorizontal,
  Pencil,
  Check,
  X,
} from "lucide-react";
import { Button } from "@astryxdesign/core/Button";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { DropdownMenu } from "@astryxdesign/core/DropdownMenu";
import { Switch } from "@astryxdesign/core/Switch";
import { NousStagePlate } from "./NousStagePlate";
import type {
  AppleType,
  BattlePreset,
  CardColor,
  CardPriorityMode,
  CommandSpellKind,
  MysticCodeRecord,
  ServantRecord,
  WaveAction,
} from "../types";
import { APPLE_LABELS } from "../types";

interface BattlePlannerPanelProps {
  presets: BattlePreset[];
  currentPreset: BattlePreset;
  servants: ServantRecord[];
  mysticCodes: MysticCodeRecord[];
  onChangePreset: (next: BattlePreset) => void;
  onSelectPresetId: (id: string) => void;
  onSavePreset: (preset: BattlePreset) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
}

function npTagClass(color: CardColor): string {
  if (color === "Buster") return "hermes-tag-buster";
  if (color === "Arts") return "hermes-tag-arts";
  return "hermes-tag-quick";
}

export const BattlePlannerPanel: React.FC<BattlePlannerPanelProps> = ({
  presets,
  currentPreset,
  servants,
  mysticCodes,
  onChangePreset,
  onSelectPresetId,
  onSavePreset,
  onDeletePreset,
}) => {
  const [activeWaveIdx, setActiveWaveIdx] = useState<0 | 1 | 2>(0);
  const [editingName, setEditingName] = useState(false);
  const [saveToast, setSaveToast] = useState<{ text: string; error?: boolean } | null>(null);

  // Level-2 Drawers: Slot Inspector (Party Picker + Flags) & Loop/Apple Inspector
  const [inspectorSlotIdx, setInspectorSlotIdx] = useState<number | null>(null);
  const [svtSearch, setSvtSearch] = useState("");
  const [loopDrawerOpen, setLoopDrawerOpen] = useState(false);

  // Level-2 Inline Parameter Picker for Targeted Skill / Order Change
  const [pendingTargetSkill, setPendingTargetSkill] = useState<{
    mode: "servant" | "master";
    actorSlot: number;
    skillIndex: number;
    skillName: string;
    needsTarget: boolean;
    choiceCount: number;
    isOrderChange: boolean;
  } | null>(null);
  const [selectedAllyTarget, setSelectedAllyTarget] = useState<number>(1);
  const [selectedChoiceIdx, setSelectedChoiceIdx] = useState<number>(1);
  const [swapFront, setSwapFront] = useState<number>(2);
  const [swapBack, setSwapBack] = useState<number>(4);

  const importInputRef = useRef<HTMLInputElement | null>(null);

  const activeWave = currentPreset.waves[activeWaveIdx];
  const currentMc =
    mysticCodes.find((m) => m.id === currentPreset.mysticCodeId) ||
    mysticCodes[0];

  const servantById = useMemo(() => {
    const map = new Map<string, ServantRecord>();
    for (const s of servants) map.set(s.id, s);
    return map;
  }, [servants]);

  const filteredServants = useMemo(() => {
    const q = svtSearch.trim().toLowerCase();
    if (!q) return servants;
    return servants.filter(
      (s) =>
        s.nameCn.toLowerCase().includes(q) ||
        s.nameJp.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        s.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [servants, svtSearch]);

  const showToast = (text: string, error = false) => {
    setSaveToast({ text, error });
    setTimeout(() => setSaveToast(null), 2400);
  };

  const updateWave = (
    updater: (w: BattlePreset["waves"][0]) => BattlePreset["waves"][0]
  ) => {
    const nextWaves = [...currentPreset.waves] as BattlePreset["waves"];
    nextWaves[activeWaveIdx] = updater({ ...nextWaves[activeWaveIdx] });
    onChangePreset({ ...currentPreset, waves: nextWaves });
  };

  const appendAction = (action: WaveAction) => {
    updateWave((w) => ({
      ...w,
      actions: [...w.actions, action],
    }));
  };

  const handleClickServantSkill = (slotNumber: number, skillIdx: 1 | 2 | 3) => {
    const slotCfg = currentPreset.party[slotNumber - 1];
    const svtMeta = slotCfg ? servantById.get(slotCfg.servantId) : undefined;
    const skMeta = svtMeta?.skills[skillIdx - 1];

    if (skMeta && (skMeta.needsTarget || skMeta.choiceCount > 0)) {
      setPendingTargetSkill({
        mode: "servant",
        actorSlot: slotNumber,
        skillIndex: skillIdx,
        skillName: `${slotCfg?.servantName || `${slotNumber}号位`} · ${skMeta.name}`,
        needsTarget: skMeta.needsTarget,
        choiceCount: skMeta.choiceCount,
        isOrderChange: false,
      });
      return;
    }

    appendAction({
      kind: "servantSkill",
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      actorSlot: slotNumber,
      skillIndex: skillIdx,
      targetSlot: null,
      choiceIndex: null,
      note: skMeta ? skMeta.name : `${slotNumber}号位技能${skillIdx}`,
    });
  };

  const handleClickMasterSkill = (skillIdx: 1 | 2 | 3) => {
    const skMeta = currentMc?.skills[skillIdx - 1];
    if (skMeta && (skMeta.needsTarget || skMeta.isOrderChange)) {
      setPendingTargetSkill({
        mode: "master",
        actorSlot: 0,
        skillIndex: skillIdx,
        skillName: `${currentMc.name} · ${skMeta.name}`,
        needsTarget: skMeta.needsTarget,
        choiceCount: 0,
        isOrderChange: skMeta.isOrderChange,
      });
      return;
    }

    appendAction({
      kind: "masterSkill",
      id: `mc_${Date.now()}`,
      skillIndex: skillIdx,
      targetSlot: null,
      orderChange: null,
      note: skMeta?.name || `御主技能${skillIdx}`,
    });
  };

  const confirmPendingSkill = () => {
    if (!pendingTargetSkill) return;
    if (pendingTargetSkill.mode === "servant") {
      appendAction({
        kind: "servantSkill",
        id: `act_${Date.now()}`,
        actorSlot: pendingTargetSkill.actorSlot,
        skillIndex: pendingTargetSkill.skillIndex,
        targetSlot: pendingTargetSkill.needsTarget ? selectedAllyTarget : null,
        choiceIndex:
          pendingTargetSkill.choiceCount > 0 ? selectedChoiceIdx : null,
        note: pendingTargetSkill.skillName,
      });
    } else if (pendingTargetSkill.isOrderChange) {
      appendAction({
        kind: "masterSkill",
        id: `swap_${Date.now()}`,
        skillIndex: pendingTargetSkill.skillIndex,
        targetSlot: null,
        orderChange: { frontSlot: swapFront, backSlot: swapBack },
        note: `换人：前排${swapFront}号 ↔ 后排${swapBack}号`,
      });
    } else {
      appendAction({
        kind: "masterSkill",
        id: `mc_${Date.now()}`,
        skillIndex: pendingTargetSkill.skillIndex,
        targetSlot: pendingTargetSkill.needsTarget ? selectedAllyTarget : null,
        orderChange: null,
        note: pendingTargetSkill.skillName,
      });
    }
    setPendingTargetSkill(null);
  };

  const addCommandSpell = (spellKind: CommandSpellKind, targetSlot: number) => {
    appendAction({
      kind: "commandSpell",
      id: `cs_${Date.now()}`,
      spellKind,
      targetSlot,
    });
  };

  const toggleNpSlot = (slot: number) => {
    updateWave((w) => {
      const exists = w.noblePhantasms.find((n) => n.slot === slot);
      if (exists) {
        return {
          ...w,
          noblePhantasms: w.noblePhantasms.filter((n) => n.slot !== slot),
        };
      }
      return {
        ...w,
        noblePhantasms: [
          ...w.noblePhantasms,
          { slot, checkNpGauge: true, minNpPercent: 100 },
        ],
      };
    });
  };

  const moveAction = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= activeWave.actions.length) return;
    updateWave((w) => {
      const arr = [...w.actions];
      const [item] = arr.splice(idx, 1);
      arr.splice(nextIdx, 0, item);
      return { ...w, actions: arr };
    });
  };

  const handleDuplicatePreset = async () => {
    const copy: BattlePreset = {
      ...structuredClone(currentPreset),
      id: `preset_${Date.now()}`,
      name: `${currentPreset.name} (副本)`,
      updatedAt: new Date().toISOString(),
    };
    await onSavePreset(copy);
    onSelectPresetId(copy.id);
    showToast("已创建脚本副本");
  };

  const handleExportPresetJson = () => {
    const blob = new Blob([JSON.stringify(currentPreset, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${currentPreset.name}.papermoon.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportPresetJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as BattlePreset;
        if (!parsed.id || !parsed.waves) throw new Error("预设结构不合法");
        parsed.id = `preset_${Date.now()}`;
        await onSavePreset(parsed);
        onSelectPresetId(parsed.id);
        showToast(`已导入预设「${parsed.name}」`);
      } catch (err) {
        showToast(`导入失败：${String(err)}`, true);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  };

  const appleSummaryText = useMemo(() => {
    const selected = APPLE_LABELS.filter((a) =>
      currentPreset.loopPolicy.appleTypes.includes(a.key)
    ).map((a) => a.label.split("（")[0]);
    return selected.length > 0 ? selected.join(" / ") : "不吃苹果";
  }, [currentPreset.loopPolicy.appleTypes]);

  const inspectedSlot =
    inspectorSlotIdx !== null ? currentPreset.party[inspectorSlotIdx] || null : null;

  return (
    <div className="space-y-9">
      {/* Hidden file input triggered from Level-2 overflow menu */}
      <input
        ref={importInputRef}
        type="file"
        accept=".json"
        onChange={handleImportPresetJson}
        className="hidden"
      />

      {/* LEVEL 1 — Nous Electric Cobalt Engraving Command Plate */}
      <NousStagePlate
        indexTag="01 // BATTLE SCRIPT"
        motif="astrolabe"
        eyebrowRight={
          <select
            value={currentPreset.id}
            onChange={(e) => onSelectPresetId(e.target.value)}
            aria-label="切换脚本预设"
            className="text-xs font-mono text-white/90 hover:text-white bg-white/12 border border-white/25 px-2 py-0.5 rounded-[2px] cursor-pointer focus:outline-none focus:border-white"
          >
            {presets.map((p) => (
              <option key={p.id} value={p.id} className="text-[#0a0b29] bg-white">
                切换预设：{p.name}
              </option>
            ))}
          </select>
        }
        title={
          editingName ? (
            <div className="flex items-center gap-2 max-w-lg pt-1">
              <input
                type="text"
                autoFocus
                value={currentPreset.name}
                onChange={(e) =>
                  onChangePreset({ ...currentPreset, name: e.target.value })
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") setEditingName(false);
                }}
                className="hermes-display text-2xl px-3 py-1 flex-1 bg-white/15 border border-white/40 text-white rounded-[2px] focus:outline-none focus:border-white"
              />
              <button
                type="button"
                onClick={() => setEditingName(false)}
                className="hermes-plate-cta"
              >
                <Check className="w-3.5 h-3.5" />
                完成
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 group">
              <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight truncate">
                {currentPreset.name}
              </h1>
              <button
                type="button"
                onClick={() => setEditingName(true)}
                className="p-1.5 rounded-[2px] text-white/75 hover:text-white hover:bg-white/15 transition-colors cursor-pointer"
                aria-label="重命名脚本"
                title="重命名脚本"
              >
                <Pencil className="w-3.5 h-3.5" strokeWidth={1.6} />
              </button>
            </div>
          )
        }
        actions={
          <>
            <button
              type="button"
              className="hermes-plate-cta"
              onClick={async () => {
                await onSavePreset(currentPreset);
                showToast("预设已保存");
              }}
            >
              <Save className="w-3.5 h-3.5" strokeWidth={1.75} />
              保存预设
            </button>

            <div
              data-astryx-media="dark"
              className="bg-white/14 border border-white/30 rounded-none"
            >
              <DropdownMenu
                button={{
                  label: "更多预设操作",
                  isIconOnly: true,
                  variant: "ghost",
                  size: "md",
                  icon: <MoreHorizontal className="w-4 h-4 text-white" strokeWidth={1.75} />,
                }}
              items={[
                {
                  id: "rename",
                  label: "重命名脚本",
                  icon: <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />,
                  onClick: () => setEditingName(true),
                },
                {
                  id: "duplicate",
                  label: "另存为副本",
                  icon: <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />,
                  onClick: handleDuplicatePreset,
                },
                {
                  id: "export",
                  label: "导出 JSON 脚本",
                  icon: <Download className="w-3.5 h-3.5" strokeWidth={1.5} />,
                  onClick: handleExportPresetJson,
                },
                {
                  id: "import",
                  label: "导入 JSON 脚本",
                  icon: <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />,
                  onClick: () => importInputRef.current?.click(),
                },
                ...(presets.length > 1
                  ? [
                      { type: "divider" as const },
                      {
                        id: "delete",
                        label: "删除当前预设",
                        variant: "destructive" as const,
                        icon: <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />,
                        onClick: () => onDeletePreset(currentPreset.id),
                      },
                    ]
                  : []),
              ]}
              />
            </div>
          </>
        }
      >
        {saveToast && (
          <div className="inline-flex items-center gap-2 text-xs font-mono py-1.5 px-3 bg-black/25 border border-white/25 text-white">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{
                backgroundColor: saveToast.error ? "#ff8787" : "var(--hermes-signal)",
              }}
            />
            {saveToast.text}
          </div>
        )}
      </NousStagePlate>

      {/* LEVEL 1 — 1–6 Party Formation Drafting Spec Sheet (Empty slots use 45° blueprint hatch) */}
      <section className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
              队伍编成
            </h2>
            <span className="text-xs text-[var(--color-text-secondary)]">
              点击任意站位更换从者或配置助战 / 退场 / 战续标记
            </span>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[var(--color-text-secondary)]">御主礼装</span>
            <select
              value={currentPreset.mysticCodeId}
              onChange={(e) => {
                const mc = mysticCodes.find((m) => m.id === e.target.value);
                if (mc) {
                  onChangePreset({
                    ...currentPreset,
                    mysticCodeId: mc.id,
                    mysticCodeName: mc.name,
                  });
                }
              }}
              className="hermes-field px-2.5 py-1.5 text-xs font-medium cursor-pointer"
            >
              {mysticCodes.map((mc) => (
                <option key={mc.id} value={mc.id}>
                  {mc.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="hermes-spec-sheet hermes-reg-corners grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 md:divide-x divide-[var(--color-border)]">
          {Array.from({ length: 6 }).map((_, idx) => {
            const slot = currentPreset.party[idx] || null;
            const svtMeta = slot ? servantById.get(slot.servantId) : undefined;
            const isFront = idx < 3;
            const flags = [
              slot?.isSupportSlot ? "助战" : null,
              slot?.sacrificeExit ? "退场" : null,
              slot?.hasGuts ? "战续" : null,
            ].filter(Boolean);

            return (
              <button
                key={idx}
                type="button"
                onClick={() => setInspectorSlotIdx(idx)}
                className={`text-left px-3.5 py-4 hover:bg-[var(--color-overlay-hover)] transition-colors cursor-pointer flex flex-col justify-between min-h-[108px] group ${
                  idx < 3 ? "border-b lg:border-b-0 border-[var(--color-border)]" : ""
                } ${!slot ? "hermes-empty-hatch" : ""}`}
              >
                <div className="flex items-center justify-between gap-2 w-full">
                  <span className="text-[11px] font-mono text-[var(--color-text-secondary)] hermes-tabular">
                    0{idx + 1} · {isFront ? "前排" : "替补"}
                  </span>
                  {svtMeta && (
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded-[2px] ${npTagClass(
                        svtMeta.npColor
                      )}`}
                    >
                      {svtMeta.npColor}
                    </span>
                  )}
                </div>

                {slot ? (
                  <div className="mt-3 space-y-1">
                    <div className="text-[13px] font-semibold leading-snug text-[var(--color-text-primary)] group-hover:text-[var(--color-text-accent)] transition-colors line-clamp-2">
                      {slot.servantName}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[11px] text-[var(--color-text-secondary)]">
                      <span className="truncate">{slot.className}</span>
                      {flags.length > 0 && (
                        <span className="text-[10px] text-[var(--color-text-accent)] shrink-0">
                          {flags.join("·")}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="mt-3 flex items-center gap-1 text-xs text-[var(--color-text-disabled)] group-hover:text-[var(--color-text-secondary)] transition-colors">
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>选择从者</span>
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* LEVEL 1 — 3-Wave Tactical Timeline (Nous Hardware Switcher + Vellum Spec Deck) */}
      <section className="hermes-spec-sheet hermes-reg-corners p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="hermes-hardware-bar min-w-[340px]" role="tablist">
            {[0, 1, 2].map((idx) => {
              const active = activeWaveIdx === idx;
              const count = currentPreset.waves[idx].actions.length;
              return (
                <button
                  key={idx}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-active={active ? "true" : "false"}
                  onClick={() => setActiveWaveIdx(idx as 0 | 1 | 2)}
                  className="hermes-hardware-tab hermes-tabular"
                >
                  <span>WAVE 0{idx + 1}</span>
                  <span
                    className="px-1.5 py-0.5 text-[10px] rounded-[2px]"
                    style={{
                      backgroundColor: active
                        ? "rgba(255,255,255,0.18)"
                        : "rgba(255,255,255,0.08)",
                      color: active && count > 0 ? "var(--hermes-signal)" : "inherit",
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <span className="text-xs font-mono text-[var(--color-text-secondary)]">
            CLICK SKILL TO APPEND → WAVE 0{activeWaveIdx + 1}
          </span>
        </div>

        {/* Flat 4-Column Skill Trigger Row (Zero nested boxes) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
          {[1, 2, 3].map((slotNum) => {
            const slotCfg = currentPreset.party[slotNum - 1];
            return (
              <div key={slotNum} className="space-y-2">
                <div className="text-xs font-medium text-[var(--color-text-secondary)] truncate hermes-tabular">
                  0{slotNum} · {slotCfg?.servantName || "前排从者"}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {([1, 2, 3] as const).map((sk) => (
                    <button
                      key={sk}
                      type="button"
                      onClick={() => handleClickServantSkill(slotNum, sk)}
                      className="h-8 rounded-[6px] border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] hover:border-[var(--color-accent)] hover:text-[var(--color-text-accent)] text-xs font-medium text-[var(--color-text-primary)] hermes-pressable"
                    >
                      技 {sk}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--color-text-secondary)] truncate">
              御主 · {currentMc?.name || "魔术礼装"}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {([1, 2, 3] as const).map((sk) => {
                const isSwap = currentMc?.skills[sk - 1]?.isOrderChange;
                return (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => handleClickMasterSkill(sk)}
                    className={`h-8 rounded-[6px] border text-xs font-medium hermes-pressable ${
                      isSwap
                        ? "border-[var(--fgo-gold)] hermes-tag-gold"
                        : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] hover:border-[var(--color-accent)] text-[var(--color-text-primary)]"
                    }`}
                  >
                    {isSwap ? "换人" : `主 ${sk}`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Inline Targeted Skill / Order Change Configurator */}
        {pendingTargetSkill && (
          <div className="rounded-[8px] bg-[var(--color-background-body)] border border-[var(--color-border-emphasized)] p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--color-text-primary)]">
                配置技能目标 · {pendingTargetSkill.skillName}
              </span>
              <button
                type="button"
                onClick={() => setPendingTargetSkill(null)}
                className="text-xs text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] cursor-pointer"
              >
                取消
              </button>
            </div>

            {pendingTargetSkill.isOrderChange ? (
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--color-text-secondary)]">换下前排</span>
                  {[1, 2, 3].map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setSwapFront(f)}
                      className={`h-7 px-2.5 rounded-[5px] border text-xs hermes-pressable ${
                        swapFront === f
                          ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                          : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-primary)]"
                      }`}
                    >
                      {f}号位
                    </button>
                  ))}
                </div>
                <ArrowLeftRight
                  className="w-3.5 h-3.5 text-[var(--color-text-secondary)]"
                  strokeWidth={1.5}
                />
                <div className="flex items-center gap-1.5">
                  <span className="text-[var(--color-text-secondary)]">换上后排</span>
                  {[4, 5, 6].map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setSwapBack(b)}
                      className={`h-7 px-2.5 rounded-[5px] border text-xs hermes-pressable ${
                        swapBack === b
                          ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                          : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-primary)]"
                      }`}
                    >
                      {b}号位
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-5 text-xs">
                {pendingTargetSkill.choiceCount > 0 && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--color-text-secondary)]">多选分支</span>
                    {Array.from({ length: pendingTargetSkill.choiceCount }).map(
                      (_, ci) => (
                        <button
                          key={ci}
                          type="button"
                          onClick={() => setSelectedChoiceIdx(ci + 1)}
                          className={`h-7 px-2.5 rounded-[5px] border text-xs hermes-pressable ${
                            selectedChoiceIdx === ci + 1
                              ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                              : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-primary)]"
                          }`}
                        >
                          选项 {ci + 1}
                        </button>
                      )
                    )}
                  </div>
                )}
                {pendingTargetSkill.needsTarget && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[var(--color-text-secondary)]">己方目标</span>
                    {[1, 2, 3].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setSelectedAllyTarget(t)}
                        className={`h-7 px-2.5 rounded-[5px] border text-xs hermes-pressable ${
                          selectedAllyTarget === t
                            ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                            : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-primary)]"
                        }`}
                      >
                        给 {t} 号位
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <Button
              variant="primary"
              size="sm"
              label={`确认加入第 ${activeWaveIdx + 1} 面`}
              onClick={confirmPendingSkill}
            />
          </div>
        )}

        {/* LEVEL 2 — Rare Tactical Commands (Enemy Target + Command Spells tucked in Collapsible) */}
        <Collapsible
          defaultIsOpen={false}
          trigger={
            <span className="text-xs text-[var(--color-text-secondary)]">
              附加指令（敌方集火目标 / 令咒充能与回血）
            </span>
          }
        >
          <div className="pt-3 flex flex-wrap items-center gap-2">
            {[1, 2, 3].map((enemyIdx) => (
              <Button
                key={enemyIdx}
                variant="secondary"
                size="sm"
                label={`集火敌方 ${enemyIdx} 号`}
                onClick={() =>
                  appendAction({
                    kind: "targetEnemy",
                    id: `en_${Date.now()}`,
                    enemyIndex: enemyIdx,
                  })
                }
              />
            ))}
            <span className="w-px h-4 bg-[var(--color-border)] mx-1" />
            <Button
              variant="secondary"
              size="sm"
              label="+ 令咒充能 (1号位)"
              onClick={() => addCommandSpell("FullNp", 1)}
            />
            <Button
              variant="secondary"
              size="sm"
              label="+ 令咒回血 (1号位)"
              onClick={() => addCommandSpell("FullHp", 1)}
            />
          </div>
        </Collapsible>

        {/* Ordered Action Steps — Clean Editorial Hairline Rows (Zero Card Wrappers) */}
        <div className="border-t border-[var(--color-border)]">
          {activeWave.actions.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--color-text-secondary)] border-b border-[var(--color-border)]">
              第 {activeWaveIdx + 1} 面暂无前置技能，直接进入宝具与指令卡阶段
            </div>
          ) : (
            activeWave.actions.map((act, i) => (
              <div
                key={act.id}
                className="hermes-row py-2.5 px-2 flex items-center justify-between gap-3 text-xs group"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono text-[11px] text-[var(--color-text-disabled)] hermes-tabular w-5 shrink-0">
                    {String(i + 1).padStart(2, "0")}
                  </span>

                  {act.kind === "servantSkill" && (
                    <span className="text-[var(--color-text-primary)] truncate hermes-tabular">
                      <strong className="font-semibold">
                        {act.actorSlot}号位 · 技能{act.skillIndex}
                      </strong>
                      {act.choiceIndex ? ` [分支${act.choiceIndex}]` : ""}
                      {act.targetSlot ? ` → ${act.targetSlot}号位` : ""}
                      {act.note && (
                        <span className="text-[var(--color-text-secondary)] ml-2">
                          {act.note}
                        </span>
                      )}
                    </span>
                  )}

                  {act.kind === "masterSkill" && (
                    <span className="text-[var(--color-text-primary)] truncate hermes-tabular">
                      <strong
                        className="font-semibold"
                        style={{
                          color: act.orderChange
                            ? "var(--fgo-gold)"
                            : "var(--fgo-arts)",
                        }}
                      >
                        御主技能{act.skillIndex}
                      </strong>
                      {act.orderChange
                        ? ` · 换人 前${act.orderChange.frontSlot} ↔ 后${act.orderChange.backSlot}`
                        : act.targetSlot
                        ? ` → ${act.targetSlot}号位`
                        : ""}
                      {act.note && (
                        <span className="text-[var(--color-text-secondary)] ml-2">
                          {act.note}
                        </span>
                      )}
                    </span>
                  )}

                  {act.kind === "commandSpell" && (
                    <span
                      className="font-medium hermes-tabular"
                      style={{ color: "var(--fgo-buster)" }}
                    >
                      令咒（
                      {act.spellKind === "FullNp"
                        ? "宝具 100% 充能"
                        : "灵基全额回血"}
                      ）→ {act.targetSlot}号位
                    </span>
                  )}

                  {act.kind === "targetEnemy" && (
                    <span
                      className="font-medium hermes-tabular"
                      style={{ color: "var(--fgo-gold)" }}
                    >
                      切换集火 → 敌方 {act.enemyIndex} 号位
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    onClick={() => moveAction(i, -1)}
                    disabled={i === 0}
                    className="p-1.5 rounded-[4px] hover:bg-[var(--color-overlay-hover)] text-[var(--color-text-secondary)] disabled:opacity-25 cursor-pointer"
                    aria-label="上移步骤"
                  >
                    <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveAction(i, 1)}
                    disabled={i === activeWave.actions.length - 1}
                    className="p-1.5 rounded-[4px] hover:bg-[var(--color-overlay-hover)] text-[var(--color-text-secondary)] disabled:opacity-25 cursor-pointer"
                    aria-label="下移步骤"
                  >
                    <ArrowDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      updateWave((w) => ({
                        ...w,
                        actions: w.actions.filter((_, idx) => idx !== i),
                      }))
                    }
                    className="p-1.5 rounded-[4px] hover:bg-[var(--color-error-muted)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-error)] cursor-pointer"
                    aria-label="删除步骤"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* NP Order & Command Card Strategy — Clean 2-Column Editorial Row */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
          <div className="space-y-2">
            <div className="hermes-section-label">
              第 {activeWaveIdx + 1} 面宝具释放顺序（点击连携 OC）
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((slot) => {
                const orderIdx = activeWave.noblePhantasms.findIndex(
                  (n) => n.slot === slot
                );
                const active = orderIdx !== -1;
                return (
                  <button
                    key={slot}
                    type="button"
                    onClick={() => toggleNpSlot(slot)}
                    className={`h-9 px-2 rounded-[6px] border text-xs hermes-tabular whitespace-nowrap hermes-pressable ${
                      active
                        ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                        : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                    }`}
                  >
                    {slot}号宝具{active ? ` · ${orderIdx + 1}发` : ""}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="hermes-section-label">残血补刀出牌策略</div>
            <div className="flex items-center gap-3">
              <select
                value={activeWave.cardStrategy.priority}
                onChange={(e) =>
                  updateWave((w) => ({
                    ...w,
                    cardStrategy: {
                      ...w.cardStrategy,
                      priority: e.target.value as CardPriorityMode,
                    },
                  }))
                }
                className="hermes-field h-9 px-3 text-xs flex-1 cursor-pointer"
              >
                <option value="BusterFirst">Buster 红卡高伤优先</option>
                <option value="ArtsFirst">Arts 蓝卡回收优先</option>
                <option value="QuickFirst">Quick 绿卡打星优先</option>
                <option value="WeakFirst">职阶克制红标最优先</option>
                <option value="SameColorChain">凑同色三连 (Brave) 优先</option>
              </select>

              <Switch
                label="克制加权"
                value={activeWave.cardStrategy.preferWeak}
                onChange={(checked) =>
                  updateWave((w) => ({
                    ...w,
                    cardStrategy: {
                      ...w.cardStrategy,
                      preferWeak: checked,
                    },
                  }))
                }
              />
            </div>
          </div>
        </div>
      </section>

      <Divider />

      {/* LEVEL 1 — Distilled Loop & AP Summary Bar (Opens Level-2 Drawer) */}
      <section className="flex flex-wrap items-center justify-between gap-4 py-1">
        <div className="space-y-1">
          <div className="hermes-section-label">周回次数与自动补体策略</div>
          <div className="text-sm text-[var(--color-text-primary)] hermes-tabular">
            目标{" "}
            <strong>
              {currentPreset.loopPolicy.targetRuns === 0
                ? "无限轮"
                : `${currentPreset.loopPolicy.targetRuns} 轮`}
            </strong>
            <span className="mx-2 text-[var(--color-border-emphasized)]">·</span>
            礼装停刷{" "}
            <strong>
              {currentPreset.loopPolicy.stopOnCeDrops === 0
                ? "不限"
                : `${currentPreset.loopPolicy.stopOnCeDrops} 张`}
            </strong>
            <span className="mx-2 text-[var(--color-border-emphasized)]">·</span>
            补体 <strong>{appleSummaryText}</strong>
            {currentPreset.loopPolicy.clearFinalAp ? " · 清空末管自然体力" : ""}
          </div>
        </div>

        <Button
          variant="secondary"
          size="md"
          label="调整周回与苹果策略"
          icon={<SlidersHorizontal className="w-3.5 h-3.5" strokeWidth={1.5} />}
          onClick={() => setLoopDrawerOpen(true)}
        />
      </section>

      {/* LEVEL 2 DRAWER A — Party Slot Inspector (Servant Picker + Support/Exit/Guts Switches) */}
      <Drawer
        isOpen={inspectorSlotIdx !== null}
        onOpenChange={(open) => {
          if (!open) {
            setInspectorSlotIdx(null);
            setSvtSearch("");
          }
        }}
        label="编辑队伍站位"
        width={440}
      >
        <DrawerHeader
          title={
            inspectorSlotIdx !== null
              ? `配置 0${inspectorSlotIdx + 1} 号位（${
                  inspectorSlotIdx < 3 ? "前排主力" : "后排替补"
                }）`
              : "配置站位"
          }
          subtitle={inspectedSlot ? `当前：${inspectedSlot.servantName}` : "当前为空槽位"}
          onOpenChange={(open) => {
            if (!open) {
              setInspectorSlotIdx(null);
              setSvtSearch("");
            }
          }}
        />

        {inspectorSlotIdx !== null && (
          <div className="p-5 space-y-6 overflow-y-auto flex-1">
            {inspectedSlot && (
              <div className="space-y-3 pb-4 border-b border-[var(--color-border)]">
                <div className="flex items-center justify-between">
                  <span className="hermes-section-label">当前站位战术标记</span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextParty = [...currentPreset.party];
                      nextParty[inspectorSlotIdx] = null;
                      onChangePreset({ ...currentPreset, party: nextParty });
                    }}
                    className="flex items-center gap-1 text-xs text-[var(--color-text-error)] hover:underline cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    清空槽位
                  </button>
                </div>

                <Switch
                  label="好友助战位"
                  description="进本时该槽位由智能助战筛选自动填入"
                  value={inspectedSlot.isSupportSlot}
                  onChange={(checked) => {
                    const nextParty = [...currentPreset.party];
                    nextParty[inspectorSlotIdx] = {
                      ...inspectedSlot,
                      isSupportSlot: checked,
                    };
                    onChangePreset({ ...currentPreset, party: nextParty });
                  }}
                />
                <Switch
                  label="宝具自动退场"
                  description="适用于大英雄、鹤小姐等放宝具后离场的从者"
                  value={inspectedSlot.sacrificeExit}
                  onChange={(checked) => {
                    const nextParty = [...currentPreset.party];
                    nextParty[inspectorSlotIdx] = {
                      ...inspectedSlot,
                      sacrificeExit: checked,
                    };
                    onChangePreset({ ...currentPreset, party: nextParty });
                  }}
                />
                <Switch
                  label="携带战续状态"
                  description="被陈宫宝具献祭时保留前排站位不补位"
                  value={inspectedSlot.hasGuts}
                  onChange={(checked) => {
                    const nextParty = [...currentPreset.party];
                    nextParty[inspectorSlotIdx] = {
                      ...inspectedSlot,
                      hasGuts: checked,
                    };
                    onChangePreset({ ...currentPreset, party: nextParty });
                  }}
                />
              </div>
            )}

            {/* Servant Search List */}
            <div className="space-y-3">
              <div className="hermes-section-label">更换或绑定从者</div>
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 text-[var(--color-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  strokeWidth={1.5}
                />
                <input
                  type="text"
                  value={svtSearch}
                  onChange={(e) => setSvtSearch(e.target.value)}
                  placeholder="搜索中文名、职阶或别称（C呆、杀狐、奥伯龙...）"
                  className="hermes-field w-full pl-9 pr-3 py-2 text-xs"
                />
              </div>

              <div className="border-t border-[var(--color-border)] max-h-[420px] overflow-y-auto">
                {filteredServants.map((svt) => (
                  <button
                    key={svt.id}
                    type="button"
                    onClick={() => {
                      const nextParty = [...currentPreset.party];
                      while (nextParty.length < 6) nextParty.push(null);
                      nextParty[inspectorSlotIdx] = {
                        servantId: svt.id,
                        servantName: svt.nameCn,
                        className: svt.className,
                        isSupportSlot:
                          inspectedSlot?.isSupportSlot ?? inspectorSlotIdx === 2,
                        sacrificeExit: svt.id === "svt_016",
                        hasGuts: inspectedSlot?.hasGuts ?? false,
                      };
                      onChangePreset({ ...currentPreset, party: nextParty });
                      setInspectorSlotIdx(null);
                      setSvtSearch("");
                    }}
                    className="w-full text-left hermes-row py-2.5 px-2 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                          {svt.nameCn}
                        </span>
                        <span className="text-[11px] text-[var(--color-text-secondary)]">
                          {svt.className} · {svt.rarity}★
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--color-text-secondary)] truncate mt-0.5">
                        {svt.aliases.slice(0, 3).join(" / ")}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded-[4px] shrink-0 ${npTagClass(
                        svt.npColor
                      )}`}
                    >
                      {svt.npColor}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* LEVEL 2 DRAWER B — Loop Policy & Apple Refill Inspector */}
      <Drawer
        isOpen={loopDrawerOpen}
        onOpenChange={setLoopDrawerOpen}
        label="周回次数与自动补体策略"
        width={420}
      >
        <DrawerHeader
          title="周回次数与自动补体"
          subtitle="设定循环上限、礼装停刷阈值及苹果食用顺序"
          onOpenChange={setLoopDrawerOpen}
        />

        <div className="p-5 space-y-6 overflow-y-auto flex-1">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                计划刷本次数（0=无限）
              </label>
              <input
                type="number"
                min={0}
                max={9999}
                value={currentPreset.loopPolicy.targetRuns}
                onChange={(e) =>
                  onChangePreset({
                    ...currentPreset,
                    loopPolicy: {
                      ...currentPreset.loopPolicy,
                      targetRuns: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="hermes-field w-full px-3 py-2 text-xs font-mono hermes-tabular"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)]">
                礼装掉满停刷（0=不限）
              </label>
              <input
                type="number"
                min={0}
                max={99}
                value={currentPreset.loopPolicy.stopOnCeDrops}
                onChange={(e) =>
                  onChangePreset({
                    ...currentPreset,
                    loopPolicy: {
                      ...currentPreset.loopPolicy,
                      stopOnCeDrops: Math.max(0, Number(e.target.value) || 0),
                    },
                  })
                }
                className="hermes-field w-full px-3 py-2 text-xs font-mono hermes-tabular"
              />
            </div>
          </div>

          <Divider />

          <div className="space-y-3">
            <div className="hermes-section-label">允许自动食用的补体道具</div>
            <div className="space-y-2.5">
              {APPLE_LABELS.map((item) => {
                const checked = currentPreset.loopPolicy.appleTypes.includes(
                  item.key
                );
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between py-1"
                  >
                    <Switch
                      label={item.label}
                      description={`恢复 ${item.badge}`}
                      value={checked}
                      onChange={(nextChecked) => {
                        const cur = currentPreset.loopPolicy.appleTypes;
                        const next: AppleType[] = nextChecked
                          ? [...cur, item.key]
                          : cur.filter((x) => x !== item.key);
                        onChangePreset({
                          ...currentPreset,
                          loopPolicy: {
                            ...currentPreset.loopPolicy,
                            appleTypes: next,
                          },
                        });
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          <Divider />

          <Switch
            label="自动清空最后一管自然体力"
            description="达到计划次数后若仍有剩余自然 AP，继续刷完且不再消耗新苹果"
            value={currentPreset.loopPolicy.clearFinalAp}
            onChange={(checked) =>
              onChangePreset({
                ...currentPreset,
                loopPolicy: {
                  ...currentPreset.loopPolicy,
                  clearFinalAp: checked,
                },
              })
            }
          />
        </div>
      </Drawer>
    </div>
  );
};
