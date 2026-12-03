import React from "react";
import { Upload, Crop, Trash2 } from "lucide-react";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Divider } from "@astryxdesign/core/Divider";
import { Switch } from "@astryxdesign/core/Switch";
import { NousStagePlate } from "./NousStagePlate";
import { backend } from "../bridge";
import type {
  BattlePreset,
  SupportRecognitionMode,
  TemplateCategory,
  TemplateMeta,
} from "../types";
import { SUPPORT_CLASS_LIST } from "../types";

interface SupportConfigPanelProps {
  preset: BattlePreset;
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
    title: "仅识别助战从者",
    desc: "匹配目标拐（如C呆/杀狐/奥伯龙）及10/10/10技能练度",
  },
  {
    key: "CeOnly",
    title: "仅识别活动/加成礼装",
    desc: "任意从者只要携带指定满破加成礼装（如午茶/无限池礼装）即入本",
  },
  {
    key: "ServantAndCe",
    title: "从者 + 礼装双重匹配",
    desc: "高要求活动周回：同时验证目标助战从者头像与携带礼装",
  },
];

export const SupportConfigPanel: React.FC<SupportConfigPanelProps> = ({
  preset,
  templates,
  onChangePreset,
  onTemplatesChanged,
  onJumpToCropper,
}) => {
  const sup = preset.support;
  const svtTemplates = templates.filter((t) => t.category === "Servant");
  const ceTemplates = templates.filter((t) => t.category === "CraftEssence");

  const updateSupport = (patch: Partial<BattlePreset["support"]>) => {
    onChangePreset({
      ...preset,
      support: { ...sup, ...patch },
    });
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
      if (category === "Servant") {
        updateSupport({ servantTemplateId: saved.id });
      } else {
        updateSupport({ ceTemplateId: saved.id });
      }
    };
    reader.readAsDataURL(file);
  };

  const activeSkillSummary = sup.minSkillLevels
    .map((lv) => (lv >= 10 ? "10" : "-"))
    .join("/");

  return (
    <div className="space-y-9">
      {/* LEVEL 1 — Nous Cobalt Optical Reticle Plate */}
      <NousStagePlate
        indexTag="02 // SUPPORT MATCHER"
        motif="reticle"
        title={
          <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
            助战从者与礼装匹配
          </h1>
        }
        subtitle="随当前脚本最高优先级生效，完整支持职阶切换、满破绿星识图、主动 3 技能及国服开放 5 被动技能练度校验"
        actions={
          <button
            type="button"
            className="hermes-plate-cta"
            onClick={onJumpToCropper}
          >
            <Crop className="w-3.5 h-3.5" strokeWidth={1.75} />
            去实时画面框选新模板
          </button>
        }
      />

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

      {/* LEVEL 1 — Servant & CE Template Library */}
      <section className="space-y-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="hermes-display text-xl font-medium text-[var(--color-text-primary)]">
            助战从者头像 & 活动礼装模板库
          </h2>
          <span className="text-xs text-[var(--color-text-secondary)]">
            点击任意条目绑定或取消当前脚本的识图模板
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Servant Template Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="hermes-section-label">目标助战从者模板</span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-accent)] hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                从本地导入头像 PNG
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => handleUploadImage("Servant", e)}
                  className="hidden"
                />
              </label>
            </div>

            {svtTemplates.length === 0 ? (
              <div className="border-t border-b border-[var(--color-border)] py-6 text-xs text-[var(--color-text-secondary)] leading-relaxed">
                暂未截取自定义从者头像模板（未绑定图片时将依据职阶与 10/10/10 技能练度匹配；可在「设备连接」画面中一键框选截取）
              </div>
            ) : (
              <div className="border-t border-[var(--color-border)]">
                {svtTemplates.map((t) => {
                  const selected = sup.servantTemplateId === t.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() =>
                        updateSupport({
                          servantTemplateId: selected ? null : t.id,
                        })
                      }
                      className={`hermes-row py-2.5 px-2.5 flex items-center gap-3 cursor-pointer ${
                        selected ? "bg-[var(--color-background-surface)]" : ""
                      }`}
                    >
                      <img
                        src={t.previewBase64}
                        alt={t.name}
                        className="w-10 h-10 rounded-[4px] object-cover bg-[var(--color-background-muted)] hermes-img-frame shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs truncate ${
                              selected
                                ? "font-semibold text-[var(--color-text-accent)]"
                                : "font-medium text-[var(--color-text-primary)]"
                            }`}
                          >
                            {t.name}
                          </span>
                          {selected && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--color-text-secondary)] hermes-tabular mt-0.5">
                          {t.width}×{t.height} px
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const next = await backend.deleteTemplate(t.id);
                          onTemplatesChanged(next);
                        }}
                        className="p-1.5 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-error)] hover:bg-[var(--color-error-muted)] transition-colors cursor-pointer shrink-0"
                        aria-label={`删除从者模板 ${t.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Craft Essence Template Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="hermes-section-label">目标活动/加成礼装模板</span>
              <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-accent)] hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                从本地导入礼装 PNG
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => handleUploadImage("CraftEssence", e)}
                  className="hidden"
                />
              </label>
            </div>

            {ceTemplates.length === 0 ? (
              <div className="border-t border-b border-[var(--color-border)] py-6 text-xs text-[var(--color-text-secondary)] leading-relaxed">
                暂未导入礼装模板。开启新活动或无限池时，点击右上角「去实时画面框选新模板」框选好友礼装即可秒级适配！
              </div>
            ) : (
              <div className="border-t border-[var(--color-border)]">
                {ceTemplates.map((t) => {
                  const selected = sup.ceTemplateId === t.id;
                  return (
                    <div
                      key={t.id}
                      onClick={() =>
                        updateSupport({
                          ceTemplateId: selected ? null : t.id,
                        })
                      }
                      className={`hermes-row py-2.5 px-2.5 flex items-center gap-3 cursor-pointer ${
                        selected ? "bg-[var(--color-background-surface)]" : ""
                      }`}
                    >
                      <img
                        src={t.previewBase64}
                        alt={t.name}
                        className="w-12 h-8 rounded-[4px] object-cover bg-[var(--color-background-muted)] hermes-img-frame shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs truncate ${
                              selected
                                ? "font-semibold text-[var(--color-text-accent)]"
                                : "font-medium text-[var(--color-text-primary)]"
                            }`}
                          >
                            {t.name}
                          </span>
                          {selected && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--color-text-secondary)] hermes-tabular mt-0.5">
                          {t.width}×{t.height} px
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          const next = await backend.deleteTemplate(t.id);
                          onTemplatesChanged(next);
                        }}
                        className="p-1.5 rounded-[4px] text-[var(--color-text-secondary)] hover:text-[var(--color-text-error)] hover:bg-[var(--color-error-muted)] transition-colors cursor-pointer shrink-0"
                        aria-label={`删除礼装模板 ${t.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  );
                })}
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

          {/* Editorial Helper Tip */}
          <div className="border-l-2 border-[var(--fgo-gold)] pl-3.5 py-1 text-xs text-[var(--color-text-secondary)] leading-relaxed">
            <strong className="font-semibold text-[var(--color-text-primary)]">
              PaperMoon 避坑建议：
            </strong>
            C呆、杀狐、奥伯龙等通用辅助拐建议将宝具要求保持为{" "}
            <strong className="font-semibold text-[var(--color-text-primary)] hermes-tabular">
              1 宝
            </strong>
            ，避免因好友列表无高宝而反复刷新卡死。
          </div>
        </div>
      </Collapsible>
    </div>
  );
};
