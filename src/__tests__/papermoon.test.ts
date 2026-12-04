import { describe, expect, it } from "vitest";
import { backend } from "../bridge";
import { APPLE_LABELS, SCREEN_LABELS, SUPPORT_CLASS_LIST } from "../types";

describe("PaperMoon Frontend Bridge & Domain Constants", () => {
  it("exposes all 10 FGO support class tabs including Mix and Extra", () => {
    expect(SUPPORT_CLASS_LIST).toHaveLength(10);
    expect(SUPPORT_CLASS_LIST.map((c) => c.key)).toEqual([
      "All",
      "Saber",
      "Archer",
      "Lancer",
      "Rider",
      "Caster",
      "Assassin",
      "Berserker",
      "Extra",
      "Mix",
    ]);
  });

  it("exposes all 5 AP refill apple tiers including BlueSapling", () => {
    expect(APPLE_LABELS.map((a) => a.key)).toContain("Gold");
    expect(APPLE_LABELS.map((a) => a.key)).toContain("Silver");
    expect(APPLE_LABELS.map((a) => a.key)).toContain("BlueSapling");
    expect(APPLE_LABELS.map((a) => a.key)).toContain("Bronze");
    expect(APPLE_LABELS.map((a) => a.key)).toContain("SaintQuartz");
  });

  it("maps every FGO screen state to a Chinese label", () => {
    expect(SCREEN_LABELS.SupportSelect).toContain("助战");
    expect(SCREEN_LABELS.BattleReady).toContain("Attack");
    expect(SCREEN_LABELS.LotteryScreen).toContain("无限池");
    expect(SCREEN_LABELS.CeEnhanceScreen).toContain("搓丸子");
  });

  it("provides fallback presets and gamedata when outside Tauri runtime", async () => {
    const gd = await backend.getStaticGamedata();
    expect(gd.servants.length).toBeGreaterThan(0);
    expect(gd.mysticCodes[0].hasOrderChange).toBe(true);

    const presets = await backend.listPresets();
    expect(presets.length).toBeGreaterThan(0);
    expect(presets[0].turns).toHaveLength(3);
    expect(presets[0].turns[0].turnNumber).toBe(1);
    expect(presets[0].turns[0].cardStrategy.preferredSlots).toEqual([1, 2, 3]);
    expect(presets[0].overflowAction).toBe("AutoCleanup");
  });
});
