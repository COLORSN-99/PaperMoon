import { invoke } from "@tauri-apps/api/core";
import { listen, UnlistenFn } from "@tauri-apps/api/event";
import type {
  AdbDiscoveryStatus,
  AppSettings,
  BattlePreset,
  CapturePreview,
  EngineLogEntry,
  EngineStatusSnapshot,
  FpCeConfig,
  GameDataBundle,
  GameScreenKind,
  LotteryConfig,
  ServantRecord,
  TemplateCategory,
  TemplateMeta,
} from "./types";

export function isTauriEnv(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

// Graceful web-preview fallback so UI also renders interactively in pure Vite browser mode
let webSettings: AppSettings = {
  customAdbPath: "",
  lastAdbAddress: "127.0.0.1:16384",
  serverRegion: "CN",
  screenRotation: "Deg0",
  notchAdaptation: true,
  autoSetSpeed: true,
  actionDelayMs: 350,
  supportScrollAdjust: 0,
  autoReconnect: true,
  autoRestartOnCrash: false,
  antiDetectJitter: true,
  clearRemainingAp: false,
  subtitleWarningAck: false,
};

const webFallbackGameData: GameDataBundle = {
  servants: [
    {
      id: "svt_284",
      nameCn: "阿尔托莉雅·卡斯特",
      nameJp: "アルトリア・キャスター",
      aliases: ["C呆", "术呆", "蓝拐"],
      className: "Caster",
      rarity: 5,
      npColor: "Arts",
      npType: "辅助",
      skills: [
        { name: "希望的魅力 A", needsTarget: false, choiceCount: 0, summary: "全体加攻20% + 全体群充30%" },
        { name: "湖之加护 A", needsTarget: true, choiceCount: 0, summary: "单体充能20% + 黄金律30%" },
        { name: "选定之剑 EX", needsTarget: true, choiceCount: 0, summary: "单体蓝魔放50% + 无敌" },
      ],
    },
    {
      id: "svt_314",
      nameCn: "光之高扬斯卡娅",
      nameJp: "光のコヤンスカヤ",
      aliases: ["杀狐", "光狐", "红拐"],
      className: "Assassin",
      rarity: 5,
      npColor: "Buster",
      npType: "群体",
      skills: [
        { name: "革新者兔女郎 A", needsTarget: true, choiceCount: 0, summary: "单体充能50% + 减CD 2回合" },
        { name: "杀戮技巧（人） A", needsTarget: true, choiceCount: 0, summary: "人之力特攻50%" },
        { name: "NFF特种服务 A", needsTarget: true, choiceCount: 0, summary: "单体红魔放50%" },
      ],
    },
    {
      id: "svt_316",
      nameCn: "奥伯龙",
      nameJp: "オベロン",
      aliases: ["蛾子", "70充"],
      className: "Pretender",
      rarity: 5,
      npColor: "Buster",
      npType: "群体",
      skills: [
        { name: "夜之帷幕 EX", needsTarget: false, choiceCount: 0, summary: "全体宝威30% + 群充20%" },
        { name: "晨曦云雀 EX", needsTarget: true, choiceCount: 0, summary: "单体充能50%" },
        { name: "梦之终结 EX", needsTarget: true, choiceCount: 0, summary: "宝威翻倍 + 红魔放50%" },
      ],
    },
    {
      id: "svt_355",
      nameCn: "伊吹童子〔Berserker〕",
      nameJp: "伊吹童子",
      aliases: ["水伊吹", "狂伊吹"],
      className: "Berserker",
      rarity: 5,
      npColor: "Arts",
      npType: "群体",
      skills: [
        { name: "盛夏女神 B", needsTarget: false, choiceCount: 0, summary: "全体加攻20%" },
        { name: "八岐之怒 EX", needsTarget: true, choiceCount: 0, summary: "单体红蓝魔放30% + 减CD" },
        { name: "大江山啦啦队 A+", needsTarget: false, choiceCount: 0, summary: "自充50% + 地特攻" },
      ],
    },
  ],
  mysticCodes: [
    {
      id: "mc_decisive_battle",
      name: "决战用迦勒底制服（新换人服）",
      aliases: ["新换人服"],
      hasOrderChange: true,
      skills: [
        { name: "强力号令", needsTarget: false, isOrderChange: false, summary: "全体加攻20%+宝威20%" },
        { name: "体力恢复", needsTarget: true, isOrderChange: false, summary: "单体回血解弱" },
        { name: "Order Change (换人)", needsTarget: false, isOrderChange: true, summary: "前后排从者交换" },
      ],
    },
  ],
  materialDrops: [
    {
      id: "mat_bell",
      name: "赦免的小钟",
      aliases: ["小钟"],
      tier: "铜素材",
      bestQuestCn: "2.6 妖精圆桌领域 · 牛津",
      chapter: "2.6 阿瓦隆·勒·菲",
      apPerDrop: 25.9,
      dropRatePercent: 81.1,
      secondaryQuestCn: "2.6 格洛斯特",
    },
  ],
};

function makeFallbackSvgDataUri(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="540" viewBox="0 0 960 540">
    <rect width="960" height="540" fill="#141829"/>
    <rect x="0" y="0" width="960" height="62" fill="#1b346b"/>
    <text x="32" y="38" fill="#e2e8f0" font-size="18" font-family="sans-serif">PaperMoon · FGO 1920×1080 沙盒画面预览 (Web 预览模式)</text>
    <rect x="55" y="145" width="830" height="110" rx="8" fill="#e2e8f0"/>
    <rect x="72" y="158" width="76" height="64" rx="6" fill="#5c94ee"/>
    <rect x="72" y="226" width="76" height="22" rx="4" fill="#3da8d4"/>
    <circle cx="140" cy="240" r="7" fill="#5cf276"/>
    <text x="170" y="192" fill="#1e293b" font-size="18" font-weight="bold" font-family="sans-serif">阿尔托莉雅·卡斯特 Lv.90  [10 / 10 / 10]  被动 [0 / 10 / 0 / 0 / 0]</text>
    <text x="170" y="224" fill="#475569" font-size="14" font-family="sans-serif">携带满破活动加成礼装 ★MLB 已识别</text>
    <rect x="55" y="275" width="830" height="110" rx="8" fill="#cbd5e1"/>
    <text x="170" y="325" fill="#1e293b" font-size="18" font-weight="bold" font-family="sans-serif">光之高扬斯卡娅 Lv.90  [10 / 10 / 10]  ★MLB 已识别</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const backend = {
  async discoverAdbDevices(): Promise<AdbDiscoveryStatus> {
    if (!isTauriEnv()) {
      return {
        adbAvailable: false,
        resolvedAdbPath: null,
        candidatePaths: ["/opt/homebrew/bin/adb"],
        devices: [
          {
            serial: "mock://fgo-sim",
            state: "device",
            model: "PaperMoon 内置 FGO 沙盒演练设备",
            isMock: true,
            resolution: "1920x1080",
            foregroundApp: "com.bilibili.fatego (模拟环境)",
          },
        ],
        activeSerial: "mock://fgo-sim",
      };
    }
    return invoke("discover_adb_devices");
  },

  async connectAdbDevice(address: string): Promise<string> {
    if (!isTauriEnv()) return `已连接沙盒: ${address}`;
    return invoke("connect_adb_device", { address });
  },

  async disconnectAdbDevice(address: string): Promise<string> {
    if (!isTauriEnv()) return `已断开: ${address}`;
    return invoke("disconnect_adb_device", { address });
  },

  async selectAdbDevice(serial: string | null): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("select_adb_device", { serial });
  },

  async setMockSimulatorScene(screen: GameScreenKind, wave: number): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("set_mock_simulator_scene", { screen, wave });
  },

  async captureLivePreview(): Promise<CapturePreview> {
    if (!isTauriEnv()) {
      return {
        base64Png: makeFallbackSvgDataUri(),
        viewport: {
          rawWidth: 1920,
          rawHeight: 1080,
          offsetX: 0,
          offsetY: 0,
          activeWidth: 1920,
          activeHeight: 1080,
          isNotchAdapted: false,
        },
        detectedScreen: "SupportSelect",
        detectedWave: 1,
        npBars: [100, 80, 100],
        detectedCards: [
          { index: 1, color: "Arts", isWeak: false, isResist: false },
          { index: 2, color: "Buster", isWeak: true, isResist: false },
          { index: 3, color: "Buster", isWeak: true, isResist: false },
          { index: 4, color: "Quick", isWeak: false, isResist: false },
          { index: 5, color: "Arts", isWeak: true, isResist: false },
        ],
        timestamp: new Date().toLocaleTimeString(),
      };
    }
    return invoke("capture_live_preview");
  },

  async sendTestTap(refX: number, refY: number): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("send_test_tap", { refX, refY });
  },

  async listTemplates(): Promise<TemplateMeta[]> {
    if (!isTauriEnv()) return [];
    return invoke("list_templates");
  },

  async cropTemplateFromScreen(params: {
    name: string;
    category: TemplateCategory;
    className: string | null;
    rx: number;
    ry: number;
    rw: number;
    rh: number;
  }): Promise<TemplateMeta> {
    return invoke("crop_template_from_screen", params);
  },

  async uploadTemplateBase64(params: {
    name: string;
    category: TemplateCategory;
    className: string | null;
    pngBase64: string;
  }): Promise<TemplateMeta> {
    return invoke("upload_template_base64", params);
  },

  async deleteTemplate(id: string): Promise<TemplateMeta[]> {
    if (!isTauriEnv()) return [];
    return invoke("delete_template", { id });
  },

  async getStaticGamedata(): Promise<GameDataBundle> {
    if (!isTauriEnv()) return webFallbackGameData;
    return invoke("get_static_gamedata");
  },

  async mergeSyncedServants(servants: ServantRecord[]): Promise<number> {
    if (!isTauriEnv()) return servants.length;
    return invoke("merge_synced_servants", { servants });
  },

  async listPresets(): Promise<BattlePreset[]> {
    if (!isTauriEnv()) {
      return [
        {
          id: "preset_web_demo",
          name: "双C呆蓝卡三连发（3T无换人6加成）",
          description: "水伊吹/仇凛/村正通用蓝卡速刷",
          updatedAt: "2026-12-02 14:40:00",
          party: [
            {
              servantId: "svt_355",
              servantName: "伊吹童子〔Berserker〕",
              className: "Berserker",
              isSupportSlot: false,
              sacrificeExit: false,
              hasGuts: false,
            },
            {
              servantId: "svt_284",
              servantName: "阿尔托莉雅·卡斯特",
              className: "Caster",
              isSupportSlot: false,
              sacrificeExit: false,
              hasGuts: false,
            },
            {
              servantId: "svt_284",
              servantName: "阿尔托莉雅·卡斯特 (助战)",
              className: "Caster",
              isSupportSlot: true,
              sacrificeExit: false,
              hasGuts: false,
            },
            null,
            null,
            null,
          ],
          mysticCodeId: "mc_decisive_battle",
          mysticCodeName: "决战用迦勒底制服（新换人服）",
          waves: [
            {
              waveNumber: 1,
              actions: [
                { kind: "servantSkill", id: "a1", actorSlot: 1, skillIndex: 1, note: "群体加攻" },
                { kind: "servantSkill", id: "a2", actorSlot: 2, skillIndex: 1, note: "群充30%" },
              ],
              noblePhantasms: [{ slot: 1, checkNpGauge: true, minNpPercent: 100 }],
              cardStrategy: { priority: "ArtsFirst", preferWeak: true, allowCleanupTurns: true, maxCleanupTurns: 2 },
            },
            {
              waveNumber: 2,
              actions: [{ kind: "servantSkill", id: "a3", actorSlot: 3, skillIndex: 1, note: "助战群充30%" }],
              noblePhantasms: [{ slot: 1, checkNpGauge: true, minNpPercent: 100 }],
              cardStrategy: { priority: "ArtsFirst", preferWeak: true, allowCleanupTurns: true, maxCleanupTurns: 2 },
            },
            {
              waveNumber: 3,
              actions: [{ kind: "servantSkill", id: "a4", actorSlot: 1, skillIndex: 3, note: "自充50%" }],
              noblePhantasms: [{ slot: 1, checkNpGauge: true, minNpPercent: 100 }],
              cardStrategy: { priority: "BusterFirst", preferWeak: true, allowCleanupTurns: true, maxCleanupTurns: 3 },
            },
          ],
          support: {
            classTab: "Caster",
            specialShiftAdapt: false,
            recognitionMode: "ServantOnly",
            servantTemplateId: null,
            servantNameHint: "阿尔托莉雅·卡斯特",
            ceTemplateId: null,
            ceNameHint: null,
            requireMlb: false,
            friendsOnly: false,
            minSkillLevels: [10, 10, 10],
            minAppendLevels: [0, 0, 0, 0, 0],
            minNpLevel: 1,
            maxScrolls: 5,
            maxRefreshes: 6,
            scrollSliderOffset: 0,
          },
          loopPolicy: {
            targetRuns: 10,
            stopOnCeDrops: 0,
            appleTypes: ["Gold", "Silver"],
            clearFinalAp: false,
          },
        },
      ];
    }
    return invoke("list_presets");
  },

  async savePreset(preset: BattlePreset): Promise<BattlePreset[]> {
    if (!isTauriEnv()) return [preset];
    return invoke("save_preset", { preset });
  },

  async deletePreset(id: string): Promise<BattlePreset[]> {
    if (!isTauriEnv()) return [];
    return invoke("delete_preset", { id });
  },

  async getSettings(): Promise<AppSettings> {
    if (!isTauriEnv()) return webSettings;
    return invoke("get_settings");
  },

  async updateSettings(settings: AppSettings): Promise<AppSettings> {
    if (!isTauriEnv()) {
      webSettings = settings;
      return webSettings;
    }
    return invoke("update_settings", { settings });
  },

  async exportPatchBundle(): Promise<string> {
    return invoke("export_patch_bundle");
  },

  async importPatchBundle(zipBase64: string): Promise<string> {
    return invoke("import_patch_bundle", { zipBase64 });
  },

  async getEngineStatus(): Promise<EngineStatusSnapshot> {
    if (!isTauriEnv()) {
      return {
        taskType: "Idle",
        paused: false,
        currentWave: 1,
        currentTurn: 1,
        completedRuns: 0,
        targetRuns: 10,
        applesUsed: 0,
        ceDropsCount: 0,
        lotterySpins: 0,
        boxesReset: 0,
        fpTenPulls: 0,
        ceBombBatchesDone: 0,
        lastDetectedScreen: "SupportSelect",
        currentStepText: "待命 — 连接 MuMu模拟器Pro 或使用内置沙盒即可启动",
        elapsedSeconds: 0,
        activeFrontline: ["伊吹童子〔Berserker〕", "阿尔托莉雅·卡斯特", "阿尔托莉雅·卡斯特 (助战)"],
      };
    }
    return invoke("get_engine_status");
  },

  async getEngineLogs(): Promise<EngineLogEntry[]> {
    if (!isTauriEnv()) return [];
    return invoke("get_engine_logs");
  },

  async clearEngineLogs(): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("clear_engine_logs");
  },

  async startBattleFarming(preset: BattlePreset): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("start_battle_farming", { preset });
  },

  async startLotteryTask(config: LotteryConfig): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("start_lottery_task", { config });
  },

  async startFpCeTask(config: FpCeConfig): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("start_fp_ce_task", { config });
  },

  async togglePauseTask(): Promise<boolean> {
    if (!isTauriEnv()) return false;
    return invoke("toggle_pause_task");
  },

  async stopActiveTask(): Promise<void> {
    if (!isTauriEnv()) return;
    return invoke("stop_active_task");
  },

  async subscribeEvents(
    onStatus: (s: EngineStatusSnapshot) => void,
    onLog: (l: EngineLogEntry) => void
  ): Promise<UnlistenFn[]> {
    if (!isTauriEnv()) return [];
    const u1 = await listen<EngineStatusSnapshot>("engine://status", (ev) =>
      onStatus(ev.payload)
    );
    const u2 = await listen<EngineLogEntry>("engine://log", (ev) =>
      onLog(ev.payload)
    );
    return [u1, u2];
  },
};
