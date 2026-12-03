export type ServerRegion = "CN" | "JP" | "TW";
export type ScreenRotation = "Deg0" | "Deg90" | "Deg180" | "Deg270";

export interface AppSettings {
  customAdbPath: string;
  lastAdbAddress: string;
  serverRegion: ServerRegion;
  screenRotation: ScreenRotation;
  notchAdaptation: boolean;
  autoSetSpeed: boolean;
  actionDelayMs: number;
  supportScrollAdjust: number;
  autoReconnect: boolean;
  autoRestartOnCrash: boolean;
  antiDetectJitter: boolean;
  clearRemainingAp: boolean;
  subtitleWarningAck: boolean;
}

export interface AdbDeviceInfo {
  serial: string;
  state: string;
  model: string;
  isMock: boolean;
  resolution: string;
  foregroundApp: string;
}

export interface AdbDiscoveryStatus {
  adbAvailable: boolean;
  resolvedAdbPath: string | null;
  candidatePaths: string[];
  devices: AdbDeviceInfo[];
  activeSerial: string | null;
}

export interface ViewportInfo {
  rawWidth: number;
  rawHeight: number;
  offsetX: number;
  offsetY: number;
  activeWidth: number;
  activeHeight: number;
  isNotchAdapted: boolean;
}

export type CardColor = "Buster" | "Arts" | "Quick" | "Unknown";

export interface DetectedCardInfo {
  index: number;
  color: CardColor;
  isWeak: boolean;
  isResist: boolean;
}

export type GameScreenKind =
  | "MainMenu"
  | "SupportSelect"
  | "PartyConfirm"
  | "ApRefillPopup"
  | "BattleReady"
  | "BattleCardSelect"
  | "BattleAnimating"
  | "BattleResultBond"
  | "BattleResultDrops"
  | "RepeatQuestPopup"
  | "NetworkRetryPopup"
  | "LotteryScreen"
  | "PresentBoxFullPopup"
  | "FpGachaScreen"
  | "CeEnhanceScreen"
  | "Unknown";

export interface CapturePreview {
  base64Png: string;
  viewport: ViewportInfo;
  detectedScreen: GameScreenKind;
  detectedWave: number;
  npBars: [number, number, number];
  detectedCards: DetectedCardInfo[];
  timestamp: string;
}

export interface PartySlotConfig {
  servantId: string;
  servantName: string;
  className: string;
  isSupportSlot: boolean;
  sacrificeExit: boolean;
  hasGuts: boolean;
}

export interface OrderChangePair {
  frontSlot: number;
  backSlot: number;
}

export type CommandSpellKind = "FullNp" | "FullHp";

export type WaveAction =
  | {
      kind: "servantSkill";
      id: string;
      actorSlot: number;
      skillIndex: number;
      targetSlot?: number | null;
      choiceIndex?: number | null;
      note?: string | null;
    }
  | {
      kind: "masterSkill";
      id: string;
      skillIndex: number;
      targetSlot?: number | null;
      orderChange?: OrderChangePair | null;
      note?: string | null;
    }
  | {
      kind: "commandSpell";
      id: string;
      spellKind: CommandSpellKind;
      targetSlot: number;
    }
  | {
      kind: "targetEnemy";
      id: string;
      enemyIndex: number;
    };

export interface NpCommand {
  slot: number;
  checkNpGauge: boolean;
  minNpPercent: number;
}

export type CardPriorityMode =
  | "BusterFirst"
  | "ArtsFirst"
  | "QuickFirst"
  | "WeakFirst"
  | "SameColorChain";

export interface CardStrategy {
  priority: CardPriorityMode;
  preferWeak: boolean;
  allowCleanupTurns: boolean;
  maxCleanupTurns: number;
}

export interface WavePlan {
  waveNumber: number;
  actions: WaveAction[];
  noblePhantasms: NpCommand[];
  cardStrategy: CardStrategy;
}

export type SupportClassTab =
  | "All"
  | "Saber"
  | "Archer"
  | "Lancer"
  | "Rider"
  | "Caster"
  | "Assassin"
  | "Berserker"
  | "Extra"
  | "Mix";

export type SupportRecognitionMode =
  | "NoneFirst"
  | "ServantOnly"
  | "CeOnly"
  | "ServantAndCe";

export interface SupportConfig {
  classTab: SupportClassTab;
  specialShiftAdapt: boolean;
  recognitionMode: SupportRecognitionMode;
  servantTemplateId: string | null;
  servantNameHint: string | null;
  ceTemplateId: string | null;
  ceNameHint: string | null;
  requireMlb: boolean;
  friendsOnly: boolean;
  minSkillLevels: [number, number, number];
  minAppendLevels: [number, number, number, number, number];
  minNpLevel: number;
  maxScrolls: number;
  maxRefreshes: number;
  scrollSliderOffset: number;
}

export type AppleType =
  | "Gold"
  | "Silver"
  | "Bronze"
  | "BlueSapling"
  | "SaintQuartz";

export interface LoopPolicy {
  targetRuns: number;
  stopOnCeDrops: number;
  appleTypes: AppleType[];
  clearFinalAp: boolean;
}

export interface BattlePreset {
  id: string;
  name: string;
  description: string;
  updatedAt: string;
  party: (PartySlotConfig | null)[];
  mysticCodeId: string;
  mysticCodeName: string;
  waves: [WavePlan, WavePlan, WavePlan];
  support: SupportConfig;
  loopPolicy: LoopPolicy;
}

export interface LotteryConfig {
  targetBoxes: number;
  spinsPerClick: number;
  resetOnGrandPrize: boolean;
  stopOnPresentBoxFull: boolean;
  autoCleanPresentBox: boolean;
}

export type FpCeSubMode = "FpGacha" | "CeBomb";

export interface FpCeConfig {
  mode: FpCeSubMode;
  targetTenPulls: number;
  stopOnWarehouseFull: boolean;
  ceBombBatches: number;
  swipeRowsCount: number;
}

export type TemplateCategory = "Servant" | "CraftEssence";

export interface TemplateMeta {
  id: string;
  name: string;
  category: TemplateCategory;
  className: string | null;
  width: number;
  height: number;
  previewBase64: string;
  createdAt: string;
}

export interface SkillBrief {
  name: string;
  needsTarget: boolean;
  choiceCount: number;
  summary: string;
}

export interface ServantRecord {
  id: string;
  nameCn: string;
  nameJp: string;
  aliases: string[];
  className: string;
  rarity: number;
  npColor: CardColor;
  npType: string;
  skills: [SkillBrief, SkillBrief, SkillBrief];
}

export interface MasterSkillBrief {
  name: string;
  needsTarget: boolean;
  isOrderChange: boolean;
  summary: string;
}

export interface MysticCodeRecord {
  id: string;
  name: string;
  aliases: string[];
  hasOrderChange: boolean;
  skills: [MasterSkillBrief, MasterSkillBrief, MasterSkillBrief];
}

export interface MaterialDropRecord {
  id: string;
  name: string;
  aliases: string[];
  tier: string;
  bestQuestCn: string;
  chapter: string;
  apPerDrop: number;
  dropRatePercent: number;
  secondaryQuestCn: string;
}

export interface GameDataBundle {
  servants: ServantRecord[];
  mysticCodes: MysticCodeRecord[];
  materialDrops: MaterialDropRecord[];
}

export type ActiveTaskType =
  | "Idle"
  | "BattleFarming"
  | "Lottery"
  | "FpGacha"
  | "CeBomb";

export interface EngineStatusSnapshot {
  taskType: ActiveTaskType;
  paused: boolean;
  currentWave: number;
  currentTurn: number;
  completedRuns: number;
  targetRuns: number;
  applesUsed: number;
  ceDropsCount: number;
  lotterySpins: number;
  boxesReset: number;
  fpTenPulls: number;
  ceBombBatchesDone: number;
  lastDetectedScreen: GameScreenKind;
  currentStepText: string;
  elapsedSeconds: number;
  activeFrontline: [string | null, string | null, string | null];
}

export interface EngineLogEntry {
  id: number;
  timestamp: string;
  level: string;
  module: string;
  message: string;
}

export const SCREEN_LABELS: Record<GameScreenKind, string> = {
  MainMenu: "迦勒底终端 / 关卡列表",
  SupportSelect: "助战选择列表",
  PartyConfirm: "出击队伍确认",
  ApRefillPopup: "AP 体力补充弹窗",
  BattleReady: "战斗指令阶段 (Attack就绪)",
  BattleCardSelect: "宝具与指令卡选牌",
  BattleAnimating: "战斗演出进行中",
  BattleResultBond: "战斗结算 · 羁绊经验",
  BattleResultDrops: "战斗结算 · 战利品掉落",
  RepeatQuestPopup: "连续出击确认弹窗",
  NetworkRetryPopup: "网络通信重试弹窗",
  LotteryScreen: "活动无限池抽奖界面",
  PresentBoxFullPopup: "礼物盒/仓库满仓提示",
  FpGachaScreen: "友情点召唤界面",
  CeEnhanceScreen: "概念礼装强化 (搓丸子)",
  Unknown: "过场加载 / 未识别画面",
};

export const SUPPORT_CLASS_LIST: { key: SupportClassTab; label: string }[] = [
  { key: "All", label: "ALL全" },
  { key: "Saber", label: "剑 Saber" },
  { key: "Archer", label: "弓 Archer" },
  { key: "Lancer", label: "枪 Lancer" },
  { key: "Rider", label: "骑 Rider" },
  { key: "Caster", label: "术 Caster" },
  { key: "Assassin", label: "杀 Assassin" },
  { key: "Berserker", label: "狂 Berserker" },
  { key: "Extra", label: "EX 额外" },
  { key: "Mix", label: "MIX 混合" },
];

export const APPLE_LABELS: { key: AppleType; label: string; badge: string }[] = [
  { key: "Gold", label: "黄金果实（金苹果）", badge: "100% AP" },
  { key: "Silver", label: "白银果实（银苹果）", badge: "50% AP" },
  { key: "BlueSapling", label: "青铜树苗（蓝苹果）", badge: "40 AP" },
  { key: "Bronze", label: "赤铜果实（铜苹果）", badge: "10 AP" },
  { key: "SaintQuartz", label: "圣晶石（谨慎开启）", badge: "100% AP" },
];
