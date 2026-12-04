import React, { useState, useMemo, useEffect } from "react";
import { Search, CloudDownload, X } from "lucide-react";
import { backend } from "../bridge";
import { NousStagePlate } from "./NousStagePlate";
import type {
  CardColor,
  CraftEssenceRecord,
  MaterialDropRecord,
  ServantRecord,
  ServerRegion,
} from "../types";

interface DatabaseLookupPanelProps {
  servants: ServantRecord[];
  craftEssences: CraftEssenceRecord[];
  materials: MaterialDropRecord[];
  defaultRegion: ServerRegion;
  onCatalogSynced: (region: ServerRegion) => Promise<void>;
}

function getTierTagClass(tier: string): string {
  if (tier.includes("金")) return "hermes-tag-gold";
  if (tier.includes("银")) return "hermes-tag-arts";
  return "hermes-tag-buster";
}

function getNpTagClass(npColor: CardColor): string {
  if (npColor === "Arts") return "hermes-tag-arts";
  if (npColor === "Quick") return "hermes-tag-quick";
  return "hermes-tag-buster";
}

export const DatabaseLookupPanel: React.FC<DatabaseLookupPanelProps> = ({
  servants,
  craftEssences,
  materials,
  defaultRegion,
  onCatalogSynced,
}) => {
  const [subTab, setSubTab] = useState<"drops" | "servants" | "ces">("servants");
  const [syncRegion, setSyncRegion] = useState<ServerRegion>(
    defaultRegion === "JP" ? "JP" : "CN"
  );
  const [query, setQuery] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<"info" | "success" | "error">(
    "info"
  );

  useEffect(() => {
    setSyncRegion(defaultRegion === "JP" ? "JP" : "CN");
  }, [defaultRegion]);

  const filteredMaterials = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return materials;
    return materials.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.tier.toLowerCase().includes(q) ||
        m.bestQuestCn.toLowerCase().includes(q) ||
        m.chapter.toLowerCase().includes(q) ||
        m.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [materials, query]);

  const filteredServants = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return servants;
    return servants.filter(
      (s) =>
        s.nameCn.toLowerCase().includes(q) ||
        s.nameJp.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q) ||
        (s.collectionNo ? `no.${s.collectionNo}`.includes(q) : false) ||
        s.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [servants, query]);

  const filteredCes = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return craftEssences;
    return craftEssences.filter(
      (c) =>
        c.nameCn.toLowerCase().includes(q) ||
        c.nameJp.toLowerCase().includes(q) ||
        String(c.collectionNo).includes(q) ||
        c.effectSummary.toLowerCase().includes(q)
    );
  }, [craftEssences, query]);

  const handleRegionChange = async (region: ServerRegion) => {
    setSyncRegion(region);
    await onCatalogSynced(region);
  };

  const handleSyncAtlasAcademy = async () => {
    setSyncing(true);
    setSyncState("info");
    const regionLabel = syncRegion === "JP" ? "日服 (JP)" : "国服 (CN)";
    setSyncMsg(
      `正在通过 Rust 后端连接 Atlas Academy 拉取最新${regionLabel}从者与概念礼装全量图鉴...`
    );
    try {
      const report = await backend.syncAtlasCatalog(syncRegion);
      await onCatalogSynced(syncRegion);
      setSyncState("success");
      setSyncMsg(
        `${regionLabel}图鉴同步完成：已缓存 ${report.servantsTotal} 骑从者（含真实技能元信息与官方头像）+ ${report.craftEssencesTotal} 张概念礼装（${report.syncedAt}）`
      );
    } catch (e) {
      setSyncState("error");
      setSyncMsg(
        `同步失败（可在「参数设置」填写可选 HTTP/SOCKS5 代理，离线时仍可使用内置从者库）：${String(e)}`
      );
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Nous Cobalt Grid Archive Plate */}
      <NousStagePlate
        indexTag="06 // CHALDEA ARCHIVE"
        motif="grid"
        title={
          <h1 className="hermes-display text-[30px] font-normal tracking-[0.01em] text-[var(--hermes-plate-ink)] leading-tight">
            双服图鉴与素材掉率
          </h1>
        }
        subtitle="支持一键同步国服 (CN) / 日服 (JP) 全量从者技能元数据与概念礼装图鉴，并自动供配队与助战组合识别调用"
        actions={
          <div className="flex items-center gap-2">
            <div className="inline-flex border border-white/25 bg-black/20 p-0.5 rounded-[2px]">
              {(["CN", "JP"] as const).map((r) => {
                const active = syncRegion === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => handleRegionChange(r)}
                    className={`px-2.5 py-1 text-[11px] font-mono cursor-pointer transition-colors ${
                      active
                        ? "bg-white text-[#102566] font-semibold"
                        : "text-white/80 hover:text-white"
                    }`}
                  >
                    {r === "CN" ? "国服 CN" : "日服 JP"}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="hermes-plate-cta"
              disabled={syncing}
              onClick={handleSyncAtlasAcademy}
            >
              <CloudDownload className="w-3.5 h-3.5" strokeWidth={1.75} />
              {syncing
                ? "正在同步..."
                : `同步${syncRegion === "JP" ? "日服" : "国服"}全量图鉴`}
            </button>
          </div>
        }
      >
        {syncMsg && (
          <div className="inline-flex items-center gap-2 text-xs font-mono py-1.5 px-3 bg-black/25 border border-white/25 text-white">
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor:
                  syncState === "error"
                    ? "#ff8787"
                    : syncState === "success"
                    ? "var(--hermes-signal)"
                    : "#9db4ff",
              }}
            />
            {syncMsg}
          </div>
        )}
      </NousStagePlate>

      {/* Underline Tabs & Crisp Search Bar */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-7" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "servants"}
              onClick={() => setSubTab("servants")}
              className={`pb-3 text-sm hermes-tabular border-b-2 -mb-px transition-colors cursor-pointer ${
                subTab === "servants"
                  ? "border-[var(--color-accent)] text-[var(--color-text-primary)] font-semibold"
                  : "border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              从者图鉴
              <span className="ml-2 text-[11px] font-mono text-[var(--color-text-secondary)]">
                {servants.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === "ces"}
              onClick={() => setSubTab("ces")}
              className={`pb-3 text-sm hermes-tabular border-b-2 -mb-px transition-colors cursor-pointer ${
                subTab === "ces"
                  ? "border-[var(--color-accent)] text-[var(--color-text-primary)] font-semibold"
                  : "border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              概念礼装
              <span className="ml-2 text-[11px] font-mono text-[var(--color-text-secondary)]">
                {craftEssences.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={subTab === "drops"}
              onClick={() => setSubTab("drops")}
              className={`pb-3 text-sm hermes-tabular border-b-2 -mb-px transition-colors cursor-pointer ${
                subTab === "drops"
                  ? "border-[var(--color-accent)] text-[var(--color-text-primary)] font-semibold"
                  : "border-transparent text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              素材掉率
              <span className="ml-2 text-[11px] font-mono text-[var(--color-text-secondary)]">
                {materials.length}
              </span>
            </button>
          </div>

          <div className="pb-2.5 flex items-center gap-3 w-full sm:w-auto sm:min-w-[320px] max-w-md">
            <div className="relative flex-1">
              <Search
                className="w-3.5 h-3.5 text-[var(--color-text-secondary)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.5}
              />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  subTab === "drops"
                    ? "搜索素材名或俗称（如 小钟、黑灰、井盖、羽毛、心脏...）"
                    : subTab === "ces"
                    ? "搜索礼装名、日文名或编号（如 午茶、黑杯、万华镜...）"
                    : "搜索从者、职阶或别称（如 C呆、杀狐、水伊吹、汇呆...）"
                }
                className="hermes-field w-full h-9 pl-9 pr-8 text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="清空搜索"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--color-text-disabled)] hover:text-[var(--color-text-primary)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.6} />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Catalog Body */}
        {subTab === "drops" && (
          <div className="overflow-x-auto">
            {filteredMaterials.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--color-text-secondary)] border-b border-[var(--color-border)]">
                未找到匹配的素材，请尝试更换俗称或章节关键词
              </div>
            ) : (
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[var(--color-border-emphasized)]">
                    <th className="hermes-section-label py-2.5 pr-4 pl-2 font-semibold">
                      素材与俗称
                    </th>
                    <th className="hermes-section-label py-2.5 px-3 font-semibold whitespace-nowrap">
                      等级
                    </th>
                    <th className="hermes-section-label py-2.5 px-3 font-semibold">
                      最优副本与章节
                    </th>
                    <th className="hermes-section-label py-2.5 px-3 font-semibold">
                      次选副产
                    </th>
                    <th className="hermes-section-label py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                      AP/个
                    </th>
                    <th className="hermes-section-label py-2.5 pl-3 pr-2 font-semibold text-right whitespace-nowrap">
                      掉率%
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMaterials.map((mat) => (
                    <tr key={mat.id} className="hermes-row">
                      <td className="py-3.5 pr-4 pl-2 align-top">
                        <div className="text-[13px] font-semibold text-[var(--color-text-primary)]">
                          {mat.name}
                        </div>
                        {mat.aliases.length > 0 && (
                          <div className="text-[11px] text-[var(--color-text-secondary)] mt-0.5">
                            {mat.aliases.join(" / ")}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-3 align-top whitespace-nowrap">
                        <span
                          className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-[4px] ${getTierTagClass(
                            mat.tier
                          )}`}
                        >
                          {mat.tier}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 align-top">
                        <div className="text-xs font-medium text-[var(--color-text-primary)]">
                          {mat.bestQuestCn}
                        </div>
                        <div className="text-[11px] text-[var(--color-text-secondary)] mt-0.5">
                          {mat.chapter}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 align-top text-xs text-[var(--color-text-secondary)]">
                        {mat.secondaryQuestCn}
                      </td>

                      <td className="py-3.5 px-3 align-top text-right whitespace-nowrap font-mono text-xs hermes-tabular font-medium text-[var(--color-text-primary)]">
                        {mat.apPerDrop}
                      </td>

                      <td
                        className="py-3.5 pl-3 pr-2 align-top text-right whitespace-nowrap font-mono text-xs hermes-tabular font-semibold"
                        style={{ color: "var(--fgo-gold)" }}
                      >
                        {mat.dropRatePercent}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {subTab === "servants" && (
          <div>
            {filteredServants.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--color-text-secondary)] border-b border-[var(--color-border)]">
                未找到匹配的从者，请尝试搜索中文名、职阶或别称
              </div>
            ) : (
              <div>
                {filteredServants.slice(0, 80).map((svt) => (
                  <div
                    key={svt.id}
                    className="hermes-row py-4 px-2 flex flex-col lg:flex-row lg:items-start gap-4 lg:gap-8"
                  >
                    {/* Left: Servant Identity & Official Face */}
                    <div className="lg:w-[34%] shrink-0 flex items-start gap-3 min-w-0">
                      {svt.faceUrl ? (
                        <img
                          src={svt.faceUrl}
                          alt={svt.nameCn}
                          loading="lazy"
                          className="w-11 h-11 rounded-[4px] object-cover bg-[var(--color-background-muted)] hermes-img-frame shrink-0"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-[4px] bg-[var(--color-background-muted)] border border-[var(--color-border)] flex items-center justify-center text-[10px] font-mono text-[var(--color-text-secondary)] shrink-0">
                          {svt.className.slice(0, 3).toUpperCase()}
                        </div>
                      )}
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold text-[var(--color-text-primary)] truncate">
                            {svt.nameCn}
                          </span>
                          <span
                            className={`text-[10px] font-medium px-1.5 py-0.5 rounded-[4px] ${getNpTagClass(
                              svt.npColor
                            )}`}
                          >
                            {svt.npColor}
                          </span>
                          {svt.collectionNo ? (
                            <span className="text-[10px] font-mono text-[var(--color-text-disabled)] hermes-tabular">
                              No.{svt.collectionNo}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--color-text-secondary)] hermes-tabular">
                          <span>
                            {svt.className} · {svt.rarity}★
                          </span>
                          {svt.aliases.length > 0 && (
                            <>
                              <span className="text-[var(--color-border-emphasized)]">
                                ·
                              </span>
                              <span className="text-[11px] text-[var(--color-text-accent)] truncate">
                                {svt.aliases.slice(0, 4).join(" / ")}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Inline 3-Skill Summary with real targeting metadata */}
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4 min-w-0">
                      {svt.skills.map((sk, idx) => (
                        <div key={idx} className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--color-text-primary)] hermes-tabular">
                            <span className="font-mono text-[11px] text-[var(--color-text-disabled)] shrink-0">
                              0{idx + 1}
                            </span>
                            <span className="truncate">{sk.name}</span>
                            {sk.needsTarget && (
                              <span className="text-[10px] px-1 py-0 rounded-[2px] bg-[var(--color-accent-muted)] text-[var(--color-text-accent)] shrink-0">
                                单体
                              </span>
                            )}
                            {sk.choiceCount > 0 && (
                              <span className="text-[10px] px-1 py-0 rounded-[2px] hermes-tag-gold shrink-0">
                                {sk.choiceCount}选1
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed line-clamp-2">
                            {sk.summary}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {filteredServants.length > 80 && (
                  <div className="py-4 text-center text-[11px] text-[var(--color-text-secondary)] hermes-tabular">
                    当前展示前 80 骑（共 {filteredServants.length} 骑），请输入从者名、编号、职阶或别称精确检索
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {subTab === "ces" && (
          <div>
            {craftEssences.length === 0 ? (
              <div className="py-12 text-center space-y-2 border-b border-[var(--color-border)]">
                <div className="text-xs font-medium text-[var(--color-text-primary)]">
                  本地尚未缓存{syncRegion === "JP" ? "日服" : "国服"}概念礼装图鉴
                </div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  点击上方「同步{syncRegion === "JP" ? "日服" : "国服"}全量图鉴」即可拉取全部概念礼装名称、稀有度与官方缩略图，供助战独立礼装匹配使用
                </p>
              </div>
            ) : filteredCes.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--color-text-secondary)] border-b border-[var(--color-border)]">
                未找到匹配的概念礼装，请尝试搜索中文名、日文名或编号
              </div>
            ) : (
              <div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-6 border-t border-[var(--color-border)]">
                  {filteredCes.slice(0, 90).map((ce) => (
                    <div
                      key={ce.id}
                      className="hermes-row py-3 px-2 flex items-center gap-3 min-w-0"
                    >
                      {ce.faceUrl ? (
                        <img
                          src={ce.faceUrl}
                          alt={ce.nameCn}
                          loading="lazy"
                          className="w-12 h-11 rounded-[4px] object-cover bg-[var(--color-background-muted)] hermes-img-frame shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-11 rounded-[4px] bg-[var(--color-background-muted)] border border-[var(--color-border)] flex items-center justify-center text-[10px] font-mono text-[var(--color-text-secondary)] shrink-0">
                          CE
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[var(--color-text-primary)] truncate">
                            {ce.nameCn}
                          </span>
                          <span className="text-[10px] font-mono text-[var(--color-text-disabled)] shrink-0 hermes-tabular">
                            No.{ce.collectionNo}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--color-text-secondary)] font-mono hermes-tabular">
                          {ce.rarity}★ · ATK {ce.atkMax} / HP {ce.hpMax}
                        </div>
                        {ce.effectSummary && (
                          <div className="text-[11px] text-[var(--color-text-secondary)] truncate">
                            {ce.effectSummary}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {filteredCes.length > 90 && (
                  <div className="py-4 text-center text-[11px] text-[var(--color-text-secondary)] hermes-tabular">
                    当前展示前 90 张（共 {filteredCes.length} 张），请输入礼装名称或编号精确检索
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
