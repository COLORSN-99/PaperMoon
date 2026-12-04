import React, { useMemo, useState } from "react";
import {
  Upload,
  Crop,
  Trash2,
  Plus,
  ArrowUp,
  ArrowDown,
  Search,
  X,
} from "lucide-react";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Switch } from "@astryxdesign/core/Switch";
import { NousStagePlate } from "./NousStagePlate";
import { backend } from "../bridge";
import type {
  BattlePreset,
  CraftEssenceRecord,
  ServantRecord,
  SupportRecognitionMode,
  SupportTargetRef,
  TemplateCategory,
  TemplateMeta,
} from "../types";
import { SUPPORT_CLASS_LIST } from "../types";

interface SupportConfigPanelProps {
  preset: BattlePreset;
  servants: ServantRecord[];
  craftEssences: CraftEssenceRecord[];
  templates: TemplateMeta[];
  onChangePreset: (next: BattlePreset) => void;
  onTemplatesChanged: (next: TemplateMeta[]) => void;
  onJumpToCropper: () => void;
}

const MODE_OPTIONS: {
  key: SupportRecognitionMode;
  title: string;
  desc: string;
}[] = [
  {
    key: "NoneFirst",
    title: "不识别（极速秒选第1位）",
    desc: "适合日常QP/种火或游戏内已用官方筛选锁死礼装的场景",
  },
  {
    key: "ServantOnly",
    title: "仅匹配目标从者列表",
    desc: "按候选顺序匹配目标从者头像及 10/10/10 技能练度",
  },
  {
    key: "CeOnly",
    title: "仅匹配目标礼装列表",
    desc: "任意从者只要携带候选列表中的礼装（可选满破绿星校验）即入本",
  },
  {
    key: "ServantAndCe",
    title: "从者 × 礼装 组合匹配",
    desc: "独立维护从者与礼装候选队列，实战仅选中同时命中两者的助战行",
  },
];

export const SupportConfigPanel: React.FC<SupportConfigPanelProps> = ({
  preset,
  servants,
  craftEssences,
  templates,
  onChangePreset,
  onTemplatesChanged,
  onJumpToCropper,
}) => {
  const sup = preset.support;
  const svtTemplates = templates.filter((t) => t.category === "Servant");
  const ceTemplates = templates.filter((t) => t.category === "CraftEssence");

  const [svtSearch, setSvtSearch] = useState("");
  const [ceSearch, setCeSearch] = useState("");

  const servantCandidates = sup.servantCandidates ?? [];
  const ceCandidates = sup.ceCandidates ?? [];

  const updateSupport = (patch: Partial<BattlePreset["support"]>) => {
    onChangePreset({
      ...preset,
      support: { ...sup, ...patch },
    });
  };

  const syncLegacyHints = (
    nextSvts: SupportTargetRef[],
    nextCes: SupportTargetRef[]
  ) => {
    updateSupport({
      servantCandidates: nextSvts,
      ceCandidates: nextCes,
      servantTemplateId: nextSvts[0]?.templateId ?? sup.servantTemplateId,
      servantNameHint: nextSvts[0]?.name ?? null,
      ceTemplateId: nextCes[0]?.templateId ?? sup.ceTemplateId,
      ceNameHint: nextCes[0]?.name ?? null,
    });
  };

  const filteredServants = useMemo(() => {
    const q = svtSearch.trim().toLowerCase();
    if (!q) return servants.slice(0, 8);
    return servants
      .filter(
        (s) =>
          s.nameCn.toLowerCase().includes(q) ||
          s.nameJp.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.aliases.some((a) => a.toLowerCase().includes(q))
      )
      .slice(0, 10);
  }, [servants, svtSearch]);

  const filteredCes = useMemo(() => {
    const q = ceSearch.trim().toLowerCase();
    if (!q) return craftEssences.slice(0, 8);
    return craftEssences
      .filter(
        (c) =>
          c.nameCn.toLowerCase().includes(q) ||
          c.nameJp.toLowerCase().includes(q) ||
          String(c.collectionNo).includes(q)
      )
      .slice(0, 10);
  }, [craftEssences, ceSearch]);

  const addServantCandidate = (svt: ServantRecord) => {
    if (servantCandidates.some((c) => c.catalogId === svt.id)) return;
    const next: SupportTargetRef[] = [
      ...servantCandidates,
      {
        id: `cand_svt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: svt.nameCn,
        catalogId: svt.id,
        templateId: null,
        faceUrl: svt.faceUrl || null,
      },
    ];
    syncLegacyHints(next, ceCandidates);
    setSvtSearch("");
  };

  const addCeCandidate = (ce: CraftEssenceRecord) => {
    if (ceCandidates.some((c) => c.catalogId === ce.id)) return;
    const next: SupportTargetRef[] = [
      ...ceCandidates,
      {
        id: `cand_ce_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: ce.nameCn,
        catalogId: ce.id,
        templateId: null,
        faceUrl: ce.faceUrl || null,
      },
    ];
    syncLegacyHints(servantCandidates, next);
    setCeSearch("");
  };

  const addTemplateAsCandidate = (tpl: TemplateMeta) => {
    if (tpl.category === "Servant") {
      if (servantCandidates.some((c) => c.templateId === tpl.id)) return;
      const next: SupportTargetRef[] = [
        ...servantCandidates,
        {
          id: `cand_tpl_${Date.now()}`,
          name: tpl.name,
          catalogId: null,
          templateId: tpl.id,
          faceUrl: null,
        },
      ];
      syncLegacyHints(next, ceCandidates);
    } else {
      if (ceCandidates.some((c) => c.templateId === tpl.id)) return;
      const next: SupportTargetRef[] = [
        ...ceCandidates,
        {
          id: `cand_tpl_${Date.now()}`,
          name: tpl.name,
          catalogId: null,
          templateId: tpl.id,
          faceUrl: null,
        },
      ];
      syncLegacyHints(servantCandidates, next);
    }
  };

  const moveCandidate = (
    kind: "servant" | "ce",
    index: number,
    delta: -1 | 1
  ) => {
    const list = kind === "servant" ? [...servantCandidates] : [...ceCandidates];
    const target = index + delta;
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    if (kind === "servant") {
      syncLegacyHints(list, ceCandidates);
    } else {
      syncLegacyHints(servantCandidates, list);
    }
  };

  const removeCandidate = (kind: "servant" | "ce", id: string) => {
    if (kind === "servant") {
      syncLegacyHints(
        servantCandidates.filter((c) => c.id !== id),
        ceCandidates
      );
    } else {
      syncLegacyHints(
        servantCandidates,
        ceCandidates.filter((c) => c.id !== id)
      );
    }
  };

  const bindCandidateTemplate = (
    kind: "servant" | "ce",
    id: string,
    templateId: string | null
  ) => {
    if (kind === "servant") {
      syncLegacyHints(
        servantCandidates.map((c) =>
          c.id === id ? { ...c, templateId } : c
        ),
        ceCandidates
      );
    } else {
      syncLegacyHints(
        servantCandidates,
        ceCandidates.map((c) => (c.id === id ? { ...c, templateId } : c))
      );
    }
  };

  const handleUploadImage = (
    category: TemplateCategory,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const saved = await backend.uploadTemplateBase64({
        name: file.name.replace(/\.[^.]+$/, ""),
        category,
        className: null,
        pngBase64: String(reader.result),
      });
      const latest = await backend.listTemplates();
      onTemplatesChanged(latest.length ? latest : [saved, ...templates]);
      addTemplateAsCandidate(saved);
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const activeSkillSummary = sup.minSkillLevels
    .map((lv) => (lv >= 10 ? "10" : "-"))
    .join("/");

  const previewImageFor = (cand: SupportTargetRef): string | null => {
    if (cand.templateId) {
      const tpl = templates.find((t) => t.id === cand.templateId);
      if (tpl) return tpl.previewBase64;
    }
    return cand.faceUrl ?? null;
  };

  return (
    <div className="space-y-9">
      {/* LEVEL 1 — Nous Cobalt Optical Reticle Plate */}
      <NousStagePlate
        indexTag="02 // SUPPORT MATCHER"
        motif="reticle"
        title={
          <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
            助战从者与礼装组合匹配
          </h1>
        }
        subtitle="将目标从者与目标礼装拆分为独立有序候选队列，实战按组合规则筛选，支持图鉴自动拉取头像或手截模板优先覆盖"
        actions={
          <button
            type="button"
            className="hermes-plate-cta"
            onClick={onJumpToCropper}
          >
            <Crop className="w-3.5 h-3.5" strokeWidth={1.75} />
            去实时画面框选覆盖模板
          </button>
        }
      >
        {/* Live Composite Match Summary Strip */}
        <div className="inline-flex flex-wrap items-center gap-2 text-xs font-mono py-1.5 px-3 bg-black/25 border border-white/25 text-white">
          <span className="text-white/70">当前实战组合规则：</span>
          <span>
            从者 [
            {servantCandidates.length > 0
              ? servantCandidates.map((c) => c.name).join(" > ")
              : sup.servantNameHint || "不限"}
            ]
          </span>
          <span className="text-white/60">×</span>
          <span>
            礼装 [
            {ceCandidates.length > 0
              ? ceCandidates.map((c) => c.name).join(" > ")
              : sup.ceNameHint || "不限"}
            ]
          </span>
          {sup.requireMlb && (
            <span className="px-1.5 py-0.5 bg-white/15 text-[10px]">
              仅限满破 ★MLB
            </span>
          )}
        </div>
      </NousStagePlate>

      {/* LEVEL 1 — 10-Class Drafting Strip + 4 Recognition Modes + 2 Primary Switches */}
      <section className="space-y-7">
        {/* 10 Class Tabs — Crisp Vellum Drafting Strip */}
        <div className="space-y-2.5">
          <div className="hermes-section-label">目标助战职阶页签</div>
          <div className="hermes-spec-sheet hermes-reg-corners grid grid-cols-5 md:grid-cols-10 divide-x divide-[var(--color-border)]">
            {SUPPORT_CLASS_LIST.map((c) => {
              const active = sup.classTab === c.key;
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => updateSupport({ classTab: c.key })}
                  className={`py-2.5 px-1 text-xs hermes-pressable ${
                    active
                      ? "bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                      : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-[var(--color-overlay-hover)]"
                  }`}
                >
                  {c.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 4 Recognition Modes — Clean Unboxed Hairline Grid */}
        <div className="space-y-2.5">
          <div className="hermes-section-label">识别与入本策略</div>
          <div className="grid grid-cols-1 md:grid-cols-4 border-t border-b border-[var(--color-border)] divide-y md:divide-y-0 md:divide-x divide-[var(--color-border)]">
            {MODE_OPTIONS.map((m) => {
              const active = sup.recognitionMode === m.key;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => updateSupport({ recognitionMode: m.key })}
                  className={`text-left px-4 py-4 transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                    active
                      ? "bg-[var(--color-background-surface)]"
                      : "hover:bg-[var(--color-overlay-hover)]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs ${
                        active
                          ? "font-semibold text-[var(--color-text-accent)]"
                          : "font-medium text-[var(--color-text-primary)]"
                      }`}
                    >
                      {m.title}
                    </span>
                    {active && (
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0"
                      />
                    )}
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--color-text-secondary)]">
                    {m.desc}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2 Primary Astryx Switches */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-1">
          <Switch
            label="仅选满破礼装 (MLB)"
            description="识图校验礼装右下角绿星标记，过滤未满破加成礼装"
            value={sup.requireMlb}
            onChange={(checked) => updateSupport({ requireMlb: checked })}
          />
          <Switch
            label="仅限好友助战"
            description="仅选择好友列表助战，确保目标助战从者可正常释放宝具"
            value={sup.friendsOnly}
            onChange={(checked) => updateSupport({ friendsOnly: checked })}
          />
        </div>
      </section>

      <Divider />

      {/* LEVEL 1 — Decoupled Servant & Craft Essence Ordered Candidate Queues */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
            独立候选队列（从者 × 礼装）
          </h2>
          <span className="text-xs text-[var(--color-text-secondary)]">
            优先按 #1 → #2 顺序匹配；单个候选绑定手截模板后将优先覆盖图鉴官方头像
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Independent Servant Candidate Queue */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="hermes-section-label">
                目标助战从者候选 ({servantCandidates.length})
              </span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-accent)] hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                导入自定义从者 PNG
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => handleUploadImage("Servant", e)}
                  className="hidden"
                />
              </label>
            </div>

            {/* Search synced Servant catalog to add */}
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[var(--color-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={svtSearch}
                onChange={(e) => setSvtSearch(e.target.value)}
                placeholder="搜索已同步从者添加到候选（如 C呆、杀狐、奥伯龙...）"
                className="hermes-field w-full h-9 pl-9 pr-8 text-xs"
              />
              {svtSearch && (
                <button
                  type="button"
                  onClick={() => setSvtSearch("")}
                  aria-label="清空从者搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-disabled)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.6} />
                </button>
              )}
            </div>

            {/* Quick pick dropdown when typing */}
            {svtSearch.trim().length > 0 && (
              <div className="border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] max-h-48 overflow-y-auto divide-y divide-[var(--color-border)]">
                {filteredServants.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-[var(--color-text-secondary)]">
                    未命中图鉴从者，可在「图鉴与素材」先同步最新双服数据
                  </div>
                ) : (
                  filteredServants.map((svt) => (
                    <button
                      key={svt.id}
                      type="button"
                      onClick={() => addServantCandidate(svt)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--color-overlay-hover)] cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {svt.faceUrl ? (
                          <img
                            src={svt.faceUrl}
                            alt={svt.nameCn}
                            className="w-7 h-7 rounded-[3px] object-cover shrink-0"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--color-text-primary)] truncate">
                            {svt.nameCn}
                          </div>
                          <div className="text-[10px] text-[var(--color-text-secondary)] truncate">
                            {svt.className} · {svt.rarity}★
                            {svt.aliases.length > 0
                              ? ` · ${svt.aliases.slice(0, 2).join("/")}`
                              : ""}
                          </div>
                        </div>
                      </div>
                      <Plus
                        className="w-3.5 h-3.5 text-[var(--color-text-accent)] shrink-0"
                        strokeWidth={1.8}
                      />
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Selected Servant Candidates */}
            {servantCandidates.length === 0 ? (
              <div className="border-t border-b border-[var(--color-border)] py-5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
                尚未添加目标从者候选。搜索上方图鉴添加，或直接点击下方已截取的手工模板加入队列。
              </div>
            ) : (
              <div className="border-t border-[var(--color-border)]">
                {servantCandidates.map((cand, idx) => {
                  const preview = previewImageFor(cand);
                  return (
                    <div
                      key={cand.id}
                      className="hermes-row py-2.5 px-2 flex items-center gap-2.5"
                    >
                      <span className="font-mono text-[11px] font-semibold text-[var(--color-text-accent)] w-5 shrink-0 hermes-tabular">
                        #{idx + 1}
                      </span>
                      {preview ? (
                        <img
                          src={preview}
                          alt={cand.name}
                          className="w-9 h-9 rounded-[4px] object-cover bg-[var(--color-background-muted)] hermes-img-frame shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-[4px] bg-[var(--color-background-muted)] border border-[var(--color-border)] flex items-center justify-center text-[10px] font-mono text-[var(--color-text-secondary)] shrink-0">
                          SVT
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                          {cand.name}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <select
                            aria-label={`${cand.name} 覆盖模板`}
                            value={cand.templateId ?? ""}
                            onChange={(e) =>
                              bindCandidateTemplate(
                                "servant",
                                cand.id,
                                e.target.value || null
                              )
                            }
                            className="hermes-field h-6 px-1.5 text-[10px] max-w-[175px]"
                          >
                            <option value="">
                              {cand.faceUrl
                                ? "识图源：官方图鉴头像"
                                : "识图源：未绑定模板"}
                            </option>
                            {svtTemplates.map((t) => (
                              <option key={t.id} value={t.id}>
                                手截覆盖：{t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveCandidate("servant", idx, -1)}
                          aria-label="上移优先级"
                          className="p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.6} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === servantCandidates.length - 1}
                          onClick={() => moveCandidate("servant", idx, 1)}
                          aria-label="下移优先级"
                          className="p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown
                            className="w-3.5 h-3.5"
                            strokeWidth={1.6}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCandidate("servant", cand.id)}
                          aria-label={`移除 ${cand.name}`}
                          className="p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-error)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick-add from existing cropped Servant templates */}
            {svtTemplates.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] text-[var(--color-text-secondary)]">
                  已截取的自定义从者模板（点击加入候选）：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {svtTemplates.map((t) => (
                    <div
                      key={t.id}
                      className="inline-flex items-center gap-1.5 border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] pl-1.5 pr-1 py-0.5 rounded-[3px] text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => addTemplateAsCandidate(t)}
                        className="inline-flex items-center gap-1.5 text-[var(--color-text-primary)] hover:text-[var(--color-text-accent)] cursor-pointer"
                      >
                        <img
                          src={t.previewBase64}
                          alt={t.name}
                          className="w-4 h-4 rounded-[2px] object-cover"
                        />
                        <span>{t.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await backend.deleteTemplate(t.id);
                          onTemplatesChanged(next);
                        }}
                        aria-label={`删除模板 ${t.name}`}
                        className="p-0.5 text-[var(--color-text-disabled)] hover:text-[var(--color-text-error)] cursor-pointer"
                      >
                        <X className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Independent Craft Essence Candidate Queue */}
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="hermes-section-label">
                目标概念礼装候选 ({ceCandidates.length})
              </span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-accent)] hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                导入自定义礼装 PNG
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => handleUploadImage("CraftEssence", e)}
                  className="hidden"
                />
              </label>
            </div>

            {/* Search synced CE catalog to add */}
            <div className="relative">
              <Search
                className="w-3.5 h-3.5 text-[var(--color-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={ceSearch}
                onChange={(e) => setCeSearch(e.target.value)}
                placeholder="搜索已同步礼装添加到候选（如 午茶、黑杯、万华镜、活动礼装...）"
                className="hermes-field w-full h-9 pl-9 pr-8 text-xs"
              />
              {ceSearch && (
                <button
                  type="button"
                  onClick={() => setCeSearch("")}
                  aria-label="清空礼装搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-disabled)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.6} />
                </button>
              )}
            </div>

            {ceSearch.trim().length > 0 && (
              <div className="border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] max-h-48 overflow-y-auto divide-y divide-[var(--color-border)]">
                {filteredCes.length === 0 ? (
                  <div className="px-3 py-3 text-xs text-[var(--color-text-secondary)]">
                    未命中图鉴礼装，可在「图鉴与素材」点击同步全量国服/日服礼装
                  </div>
                ) : (
                  filteredCes.map((ce) => (
                    <button
                      key={ce.id}
                      type="button"
                      onClick={() => addCeCandidate(ce)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-[var(--color-overlay-hover)] cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {ce.faceUrl ? (
                          <img
                            src={ce.faceUrl}
                            alt={ce.nameCn}
                            className="w-8 h-7 rounded-[3px] object-cover shrink-0"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--color-text-primary)] truncate">
                            {ce.nameCn}
                          </div>
                          <div className="text-[10px] text-[var(--color-text-secondary)] font-mono truncate">
                            No.{ce.collectionNo} · {ce.rarity}★
                          </div>
                        </div>
                      </div>
                      <Plus
                        className="w-3.5 h-3.5 text-[var(--color-text-accent)] shrink-0"
                        strokeWidth={1.8}
                      />
                    </button>
                  ))
                )}
              </div>
            )}

            {/* Selected CE Candidates */}
            {ceCandidates.length === 0 ? (
              <div className="border-t border-b border-[var(--color-border)] py-5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
                尚未添加目标礼装候选。新活动上线后可直接同步图鉴检索，或在「设备连接」实时画面框选截取活动礼装。
              </div>
            ) : (
              <div className="border-t border-[var(--color-border)]">
                {ceCandidates.map((cand, idx) => {
                  const preview = previewImageFor(cand);
                  return (
                    <div
                      key={cand.id}
                      className="hermes-row py-2.5 px-2 flex items-center gap-2.5"
                    >
                      <span className="font-mono text-[11px] font-semibold text-[var(--color-text-accent)] w-5 shrink-0 hermes-tabular">
                        #{idx + 1}
                      </span>
                      {preview ? (
                        <img
                          src={preview}
                          alt={cand.name}
                          className="w-11 h-8 rounded-[4px] object-cover bg-[var(--color-background-muted)] hermes-img-frame shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-8 rounded-[4px] bg-[var(--color-background-muted)] border border-[var(--color-border)] flex items-center justify-center text-[10px] font-mono text-[var(--color-text-secondary)] shrink-0">
                          CE
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                          {cand.name}
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <select
                            aria-label={`${cand.name} 覆盖模板`}
                            value={cand.templateId ?? ""}
                            onChange={(e) =>
                              bindCandidateTemplate(
                                "ce",
                                cand.id,
                                e.target.value || null
                              )
                            }
                            className="hermes-field h-6 px-1.5 text-[10px] max-w-[175px]"
                          >
                            <option value="">
                              {cand.faceUrl
                                ? "识图源：官方图鉴缩略图"
                                : "识图源：未绑定模板"}
                            </option>
                            {ceTemplates.map((t) => (
                              <option key={t.id} value={t.id}>
                                手截覆盖：{t.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveCandidate("ce", idx, -1)}
                          aria-label="上移优先级"
                          className="p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" strokeWidth={1.6} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === ceCandidates.length - 1}
                          onClick={() => moveCandidate("ce", idx, 1)}
                          aria-label="下移优先级"
                          className="p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown
                            className="w-3.5 h-3.5"
                            strokeWidth={1.6}
                          />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeCandidate("ce", cand.id)}
                          aria-label={`移除 ${cand.name}`}
                          className="p-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-error)] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Quick-add from existing cropped CE templates */}
            {ceTemplates.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] text-[var(--color-text-secondary)]">
                  已截取的自定义礼装模板（点击加入候选）：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ceTemplates.map((t) => (
                    <div
                      key={t.id}
                      className="inline-flex items-center gap-1.5 border border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] pl-1.5 pr-1 py-0.5 rounded-[3px] text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => addTemplateAsCandidate(t)}
                        className="inline-flex items-center gap-1.5 text-[var(--color-text-primary)] hover:text-[var(--color-text-accent)] cursor-pointer"
                      >
                        <img
                          src={t.previewBase64}
                          alt={t.name}
                          className="w-5 h-3.5 rounded-[2px] object-cover"
                        />
                        <span>{t.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const next = await backend.deleteTemplate(t.id);
                          onTemplatesChanged(next);
                        }}
                        aria-label={`删除模板 ${t.name}`}
                        className="p-0.5 text-[var(--color-text-disabled)] hover:text-[var(--color-text-error)] cursor-pointer"
                      >
                        <X className="w-3 h-3" strokeWidth={1.6} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      <Divider />

      {/* LEVEL 2 — Advanced Skill, Append, Scroll & Refresh Parameters */}
      <Collapsible
        defaultIsOpen={false}
        trigger={
          <div className="flex flex-wrap items-center gap-3 text-left">
            <span className="hermes-display text-lg font-medium text-[var(--color-text-primary)]">
              高级练度与刷新参数
            </span>
            <span className="text-xs font-mono text-[var(--color-text-secondary)] hermes-tabular">
              主动 {activeSkillSummary} · 宝具 ≥{sup.minNpLevel} · 下滑上限{" "}
              {sup.maxScrolls} · 刷新上限 {sup.maxRefreshes}
            </span>
          </div>
        }
      >
        <div className="pt-5 space-y-6">
          {/* Active 3 Skills + CN 5 Append Skills */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-2.5">
              <div className="hermes-section-label">
                主动技能满级要求（勾选即要求 10 级金标）
              </div>
              <div className="grid grid-cols-3 gap-2">
                {[0, 1, 2].map((i) => {
                  const req10 = sup.minSkillLevels[i] >= 10;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        const next = [...sup.minSkillLevels] as [
                          number,
                          number,
                          number
                        ];
                        next[i] = req10 ? 1 : 10;
                        updateSupport({ minSkillLevels: next });
                      }}
                      className={`h-9 rounded-[6px] border text-xs hermes-tabular hermes-pressable ${
                        req10
                          ? "border-[var(--fgo-gold)] hermes-tag-gold font-semibold"
                          : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                      }`}
                    >
                      技能{i + 1}: {req10 ? "10级" : "不限"}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="hermes-section-label">
                国服 5 被动技能要求（如点亮「被动2」要求满初始20充能）
              </div>
              <div className="grid grid-cols-5 gap-1.5">
                {[0, 1, 2, 3, 4].map((i) => {
                  const req10 = sup.minAppendLevels[i] >= 10;
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => {
                        const next = [...sup.minAppendLevels] as [
                          number,
                          number,
                          number,
                          number,
                          number
                        ];
                        next[i] = req10 ? 0 : 10;
                        updateSupport({ minAppendLevels: next });
                      }}
                      className={`h-9 rounded-[6px] border text-[11px] hermes-tabular hermes-pressable ${
                        req10
                          ? "border-[var(--color-accent)] bg-[var(--color-accent)] text-[var(--color-on-accent)] font-semibold"
                          : "border-[var(--color-border-emphasized)] bg-[var(--color-background-surface)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                      }`}
                    >
                      被{i + 1}:{req10 ? "10" : "-"}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Scroll, Refresh & NP Limits */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                单轮最大下滑
              </label>
              <input
                type="number"
                min={0}
                max={12}
                value={sup.maxScrolls}
                onChange={(e) =>
                  updateSupport({ maxScrolls: Number(e.target.value) || 0 })
                }
                className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                列表刷新上限
              </label>
              <input
                type="number"
                min={0}
                max={30}
                value={sup.maxRefreshes}
                onChange={(e) =>
                  updateSupport({ maxRefreshes: Number(e.target.value) || 0 })
                }
                className="hermes-field w-full h-9 px-3 text-xs font-mono hermes-tabular"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--color-text-secondary)] block">
                最低宝具等级
              </label>
              <select
                value={sup.minNpLevel}
                onChange={(e) =>
                  updateSupport({ minNpLevel: Number(e.target.value) })
                }
                className="hermes-field w-full h-9 px-3 text-xs font-medium hermes-tabular cursor-pointer"
              >
                {[1, 2, 3, 4, 5].map((lv) => (
                  <option key={lv} value={lv}>
                    ≥ {lv} 宝
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Story Special Shift Switch */}
          <div className="pt-1">
            <Switch
              label="主线特殊关卡「推荐助战」按钮右偏适配"
              description="当主线关卡出现额外「推荐助战」页签导致职阶栏整体右移时启用此项"
              value={sup.specialShiftAdapt}
              onChange={(checked) =>
                updateSupport({ specialShiftAdapt: checked })
              }
            />
          </div>

          {/* Clean Hairline Helper Tip */}
          <div className="rounded-[4px] border border-[var(--color-border-emphasized)] bg-[var(--color-background-muted)] px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)] leading-relaxed">
            <strong className="font-semibold text-[var(--color-text-primary)]">
              配置提示：
            </strong>
            C呆、杀狐、奥伯龙等通用辅助拐建议将宝具要求保持为{" "}
            <strong className="font-semibold text-[var(--color-text-primary)] hermes-tabular">
              1 宝
            </strong>
            ，避免因好友列表无高宝而反复刷新。
          </div>
        </div>
      </Collapsible>
    </div>
  );
};
