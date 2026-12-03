import React, { useState, useMemo } from "react";
import { Search, CloudDownload, X } from "lucide-react";
import { backend } from "../bridge";
import { NousStagePlate } from "./NousStagePlate";
import type {
  CardColor,
  MaterialDropRecord,
  ServantRecord,
} from "../types";

interface DatabaseLookupPanelProps {
  servants: ServantRecord[];
  materials: MaterialDropRecord[];
  onServantsSynced: () => Promise<void>;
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
  materials,
  onServantsSynced,
}) => {
  const [subTab, setSubTab] = useState<"drops" | "servants">("drops");
  const [query, setQuery] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<"info" | "success" | "error">(
    "info"
  );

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
        s.aliases.some((a) => a.toLowerCase().includes(q))
    );
  }, [servants, query]);

  const handleSyncAtlasAcademy = async () => {
    setSyncing(true);
    setSyncState("info");
    setSyncMsg("正在连接 Atlas Academy CN 公开数据库同步最新国服从者列表...");
    try {
      const resp = await fetch(
        "https://api.atlasacademy.io/export/CN/basic_servant.json"
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const rawList = (await resp.json()) as Array<{
        collectionNo: number;
        name: string;
        className: string;
        rarity: number;
        noblePhantasms?: Array<{ card?: string }>;
      }>;

      const mapped: ServantRecord[] = rawList
        .filter((item) => item.collectionNo > 0 && item.rarity >= 1)
        .map((item) => {
          const cardRaw = (
            item.noblePhantasms?.[0]?.card || "buster"
          ).toLowerCase();
          const npColor: CardColor = cardRaw.includes("arts")
            ? "Arts"
            : cardRaw.includes("quick")
            ? "Quick"
            : "Buster";
          const capClass =
            item.className.charAt(0).toUpperCase() + item.className.slice(1);
          return {
            id: `svt_atlas_${item.collectionNo}`,
            nameCn: item.name,
            nameJp: item.name,
            aliases: [`No.${item.collectionNo}`],
            className: capClass,
            rarity: item.rarity,
            npColor,
            npType: "宝具",
            skills: [
              {
                name: "1技能",
                needsTarget: false,
                choiceCount: 0,
                summary: "从者1技能",
              },
              {
                name: "2技能",
                needsTarget: false,
                choiceCount: 0,
                summary: "从者2技能",
              },
              {
                name: "3技能",
                needsTarget: false,
                choiceCount: 0,
                summary: "从者3技能",
              },
            ],
          };
        });

      const added = await backend.mergeSyncedServants(mapped);
      await onServantsSynced();
      setSyncState("success");
      setSyncMsg(`同步成功！已合并新增 ${added} 骑国服从者至本地编队库`);
    } catch (e) {
      setSyncState("error");
      setSyncMsg(
        `在线同步失败（离线状态仍可正常使用内置主流从者库）：${String(e)}`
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
            素材掉率与从者图鉴
          </h1>
        }
        actions={
          <button
            type="button"
            className="hermes-plate-cta"
            disabled={syncing}
            onClick={handleSyncAtlasAcademy}
          >
            <CloudDownload className="w-3.5 h-3.5" strokeWidth={1.75} />
            {syncing ? "同步中..." : "同步全量国服图鉴"}
          </button>
        }
      >
        {syncMsg && (
          <div className="inline-flex items-center gap-2 text-xs font-mono py-1.5 px-3 bg-black/25 border border-white/25 text-white">
            <span
              className="w-1.5 h-1.5 rounded-full"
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
                    ? "搜索素材名或俗称（如 小钟、黑灰、井盖、羽毛、心脏、金蛋...）"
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
        {subTab === "drops" ? (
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
        ) : (
          <div>
            {filteredServants.length === 0 ? (
              <div className="py-12 text-center text-xs text-[var(--color-text-secondary)] border-b border-[var(--color-border)]">
                未找到匹配的从者，请尝试搜索中文名、职阶或黑话别称
              </div>
            ) : (
              <div>
                {filteredServants.slice(0, 60).map((svt) => (
                  <div
                    key={svt.id}
                    className="hermes-row py-4 px-2 flex flex-col lg:flex-row lg:items-start gap-4 lg:gap-8"
                  >
                    {/* Left: Servant Identity */}
                    <div className="lg:w-[32%] shrink-0 space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {svt.nameCn}
                        </span>
                        <span
                          className={`text-[10px] font-medium px-1.5 py-0.5 rounded-[4px] ${getNpTagClass(
                            svt.npColor
                          )}`}
                        >
                          {svt.npColor}
                        </span>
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
                            <span className="text-[11px] text-[var(--color-text-accent)]">
                              {svt.aliases.join(" / ")}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right: Inline 3-Skill Summary */}
                    <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-4 min-w-0">
                      {svt.skills.map((sk, idx) => (
                        <div key={idx} className="min-w-0 space-y-1">
                          <div className="text-xs font-medium text-[var(--color-text-primary)] truncate hermes-tabular">
                            <span className="font-mono text-[11px] text-[var(--color-text-disabled)] mr-1.5">
                              0{idx + 1}
                            </span>
                            {sk.name}
                          </div>
                          <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed line-clamp-2">
                            {sk.summary}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {filteredServants.length > 60 && (
                  <div className="py-4 text-center text-[11px] text-[var(--color-text-secondary)] hermes-tabular">
                    当前展示前 60 骑（共 {filteredServants.length}{" "}
                    骑），请输入从者名、职阶或别称精确检索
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
