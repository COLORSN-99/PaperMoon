use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ServerRegion {
    CN,
    JP,
    TW,
}

impl Default for ServerRegion {
    fn default() -> Self {
        Self::CN
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ScreenRotation {
    Deg0,
    Deg90,
    Deg180,
    Deg270,
}

impl Default for ScreenRotation {
    fn default() -> Self {
        Self::Deg0
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub custom_adb_path: String,
    pub last_adb_address: String,
    pub server_region: ServerRegion,
    pub screen_rotation: ScreenRotation,
    pub notch_adaptation: bool,
    pub auto_set_speed: bool,
    pub action_delay_ms: u64,
    pub support_scroll_adjust: i32,
    pub auto_reconnect: bool,
    pub auto_restart_on_crash: bool,
    pub anti_detect_jitter: bool,
    pub clear_remaining_ap: bool,
    pub subtitle_warning_ack: bool,
    #[serde(default)]
    pub http_proxy: String,
    #[serde(default)]
    pub allow_saint_quartz_refill: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            custom_adb_path: String::new(),
            last_adb_address: "127.0.0.1:16384".to_string(),
            server_region: ServerRegion::CN,
            screen_rotation: ScreenRotation::Deg0,
            notch_adaptation: true,
            auto_set_speed: true,
            action_delay_ms: 350,
            support_scroll_adjust: 0,
            auto_reconnect: true,
            auto_restart_on_crash: false,
            anti_detect_jitter: true,
            clear_remaining_ap: false,
            subtitle_warning_ack: false,
            http_proxy: String::new(),
            allow_saint_quartz_refill: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbDiscoveryStatus {
    pub adb_available: bool,
    pub resolved_adb_path: Option<String>,
    pub candidate_paths: Vec<String>,
    pub devices: Vec<AdbDeviceInfo>,
    pub active_serial: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdbDeviceInfo {
    pub serial: String,
    pub state: String,
    pub model: String,
    pub resolution: String,
    pub foreground_app: String,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ViewportInfo {
    pub raw_width: u32,
    pub raw_height: u32,
    pub offset_x: u32,
    pub offset_y: u32,
    pub active_width: u32,
    pub active_height: u32,
    pub is_notch_adapted: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CardColor {
    Buster,
    Arts,
    Quick,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedCardInfo {
    pub index: u8,
    pub color: CardColor,
    #[serde(default)]
    pub owner_slot: Option<u8>,
    #[serde(default)]
    pub owner_servant_id: Option<String>,
    #[serde(default)]
    pub is_weak: bool,
    #[serde(default)]
    pub is_resist: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum GameScreenKind {
    MainMenu,
    SupportSelect,
    PartyConfirm,
    ApRefillPopup,
    BattleReady,
    BattleCardSelect,
    BattleAnimating,
    BattleResultBond,
    BattleResultDrops,
    RepeatQuestPopup,
    NetworkRetryPopup,
    LotteryScreen,
    PresentBoxFullPopup,
    FpGachaScreen,
    CeEnhanceScreen,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CapturePreview {
    pub base64_png: String,
    pub viewport: ViewportInfo,
    pub detected_screen: GameScreenKind,
    pub detected_wave: u8,
    pub np_bars: [u8; 3],
    pub detected_cards: Vec<DetectedCardInfo>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PartySlotConfig {
    pub servant_id: String,
    pub servant_name: String,
    pub class_name: String,
    pub is_support_slot: bool,
    pub sacrifice_exit: bool,
    pub has_guts: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OrderChangePair {
    pub front_slot: u8,
    pub back_slot: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CommandSpellKind {
    FullNp,
    FullHp,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum WaveAction {
    #[serde(rename_all = "camelCase")]
    ServantSkill {
        id: String,
        actor_slot: u8,
        skill_index: u8,
        target_slot: Option<u8>,
        choice_index: Option<u8>,
        note: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    MasterSkill {
        id: String,
        skill_index: u8,
        target_slot: Option<u8>,
        order_change: Option<OrderChangePair>,
        note: Option<String>,
    },
    #[serde(rename_all = "camelCase")]
    CommandSpell {
        id: String,
        spell_kind: CommandSpellKind,
        target_slot: u8,
    },
    #[serde(rename_all = "camelCase")]
    TargetEnemy {
        id: String,
        enemy_index: u8,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NpCommand {
    pub slot: u8,
    pub check_np_gauge: bool,
    pub min_np_percent: u8,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CardPriorityMode {
    BusterFirst,
    ArtsFirst,
    QuickFirst,
    OwnerFirst,
    SameColorChain,
    /// Legacy alias kept only for backwards-compatible deserialization of old presets
    WeakFirst,
}

fn default_preferred_slots() -> Vec<u8> {
    vec![1, 2, 3]
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CardStrategy {
    pub priority: CardPriorityMode,
    #[serde(default = "default_preferred_slots")]
    pub preferred_slots: Vec<u8>,
    #[serde(default)]
    pub prefer_same_owner_brave_chain: bool,
    #[serde(default)]
    pub prefer_weak: bool,
    #[serde(default)]
    pub allow_cleanup_turns: bool,
    #[serde(default)]
    pub max_cleanup_turns: u8,
}

impl Default for CardStrategy {
    fn default() -> Self {
        Self {
            priority: CardPriorityMode::BusterFirst,
            preferred_slots: vec![1, 2, 3],
            prefer_same_owner_brave_chain: true,
            prefer_weak: false,
            allow_cleanup_turns: true,
            max_cleanup_turns: 3,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OverflowTurnAction {
    AutoCleanup,
    PauseForTakeover,
}

impl Default for OverflowTurnAction {
    fn default() -> Self {
        Self::AutoCleanup
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnPlan {
    #[serde(alias = "waveNumber")]
    pub turn_number: u8,
    pub actions: Vec<WaveAction>,
    pub noble_phantasms: Vec<NpCommand>,
    pub card_strategy: CardStrategy,
}

pub type WavePlan = TurnPlan;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SupportClassTab {
    All,
    Saber,
    Archer,
    Lancer,
    Rider,
    Caster,
    Assassin,
    Berserker,
    Extra,
    Mix,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum SupportRecognitionMode {
    NoneFirst,
    ServantOnly,
    CeOnly,
    ServantAndCe,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportTargetRef {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub catalog_id: Option<String>,
    #[serde(default)]
    pub template_id: Option<String>,
    #[serde(default)]
    pub face_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupportConfig {
    pub class_tab: SupportClassTab,
    pub special_shift_adapt: bool,
    pub recognition_mode: SupportRecognitionMode,
    #[serde(default)]
    pub servant_candidates: Vec<SupportTargetRef>,
    #[serde(default)]
    pub ce_candidates: Vec<SupportTargetRef>,
    pub servant_template_id: Option<String>,
    pub servant_name_hint: Option<String>,
    pub ce_template_id: Option<String>,
    pub ce_name_hint: Option<String>,
    pub require_mlb: bool,
    pub friends_only: bool,
    pub min_skill_levels: [u8; 3],
    pub min_append_levels: [u8; 5],
    pub min_np_level: u8,
    pub max_scrolls: u8,
    pub max_refreshes: u8,
    pub scroll_slider_offset: i32,
}

impl Default for SupportConfig {
    fn default() -> Self {
        Self {
            class_tab: SupportClassTab::Caster,
            special_shift_adapt: false,
            recognition_mode: SupportRecognitionMode::ServantOnly,
            servant_candidates: Vec::new(),
            ce_candidates: Vec::new(),
            servant_template_id: None,
            servant_name_hint: Some("阿尔托莉雅·卡斯特".to_string()),
            ce_template_id: None,
            ce_name_hint: None,
            require_mlb: false,
            friends_only: false,
            min_skill_levels: [10, 10, 10],
            min_append_levels: [0, 0, 0, 0, 0],
            min_np_level: 1,
            max_scrolls: 5,
            max_refreshes: 6,
            scroll_slider_offset: 0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AppleType {
    Gold,
    Silver,
    Bronze,
    BlueSapling,
    SaintQuartz,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoopPolicy {
    pub target_runs: u32,
    pub stop_on_ce_drops: u32,
    pub apple_types: Vec<AppleType>,
    pub clear_final_ap: bool,
}

impl Default for LoopPolicy {
    fn default() -> Self {
        Self {
            target_runs: 10,
            stop_on_ce_drops: 0,
            apple_types: vec![AppleType::Gold, AppleType::Silver],
            clear_final_ap: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattlePreset {
    pub id: String,
    pub name: String,
    pub description: String,
    pub updated_at: String,
    pub party: Vec<Option<PartySlotConfig>>,
    pub mystic_code_id: String,
    pub mystic_code_name: String,
    #[serde(alias = "waves")]
    pub turns: Vec<TurnPlan>,
    #[serde(default)]
    pub overflow_action: OverflowTurnAction,
    #[serde(default)]
    pub overflow_strategy: CardStrategy,
    pub support: SupportConfig,
    pub loop_policy: LoopPolicy,
}

impl BattlePreset {
    pub fn normalize(&mut self) {
        if self.turns.is_empty() {
            self.turns.push(TurnPlan {
                turn_number: 1,
                actions: Vec::new(),
                noble_phantasms: Vec::new(),
                card_strategy: CardStrategy::default(),
            });
        }
        for (idx, turn) in self.turns.iter_mut().enumerate() {
            turn.turn_number = (idx + 1) as u8;
            if turn.card_strategy.preferred_slots.is_empty() {
                turn.card_strategy.preferred_slots = vec![1, 2, 3];
            }
        }
        if self.overflow_strategy.preferred_slots.is_empty() {
            self.overflow_strategy.preferred_slots = vec![1, 2, 3];
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LotteryConfig {
    pub target_boxes: u32,
    pub spins_per_click: u32,
    pub reset_on_grand_prize: bool,
    pub stop_on_present_box_full: bool,
    pub auto_clean_present_box: bool,
}

impl Default for LotteryConfig {
    fn default() -> Self {
        Self {
            target_boxes: 20,
            spins_per_click: 100,
            reset_on_grand_prize: false,
            stop_on_present_box_full: true,
            auto_clean_present_box: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum FpCeSubMode {
    FpGacha,
    CeBomb,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FpCeConfig {
    pub mode: FpCeSubMode,
    pub target_ten_pulls: u32,
    pub stop_on_warehouse_full: bool,
    pub ce_bomb_batches: u32,
    pub swipe_rows_count: u8,
}

impl Default for FpCeConfig {
    fn default() -> Self {
        Self {
            mode: FpCeSubMode::FpGacha,
            target_ten_pulls: 50,
            stop_on_warehouse_full: true,
            ce_bomb_batches: 15,
            swipe_rows_count: 4,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TemplateCategory {
    Servant,
    CraftEssence,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TemplateMeta {
    pub id: String,
    pub name: String,
    pub category: TemplateCategory,
    pub class_name: Option<String>,
    pub width: u32,
    pub height: u32,
    pub preview_base64: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServantRecord {
    pub id: String,
    #[serde(default)]
    pub collection_no: u32,
    pub name_cn: String,
    pub name_jp: String,
    pub aliases: Vec<String>,
    pub class_name: String,
    pub rarity: u8,
    pub np_color: CardColor,
    pub np_type: String,
    #[serde(default)]
    pub face_url: String,
    #[serde(default)]
    pub region: ServerRegion,
    pub skills: [SkillBrief; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CraftEssenceRecord {
    pub id: String,
    pub collection_no: u32,
    pub name_cn: String,
    pub name_jp: String,
    pub rarity: u8,
    pub atk_max: u32,
    pub hp_max: u32,
    #[serde(default)]
    pub effect_summary: String,
    #[serde(default)]
    pub face_url: String,
    #[serde(default)]
    pub region: ServerRegion,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogSyncReport {
    pub region: ServerRegion,
    pub servants_total: usize,
    pub craft_essences_total: usize,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillBrief {
    pub name: String,
    pub needs_target: bool,
    pub choice_count: u8,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MysticCodeRecord {
    pub id: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub has_order_change: bool,
    pub skills: [MasterSkillBrief; 3],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MasterSkillBrief {
    pub name: String,
    pub needs_target: bool,
    pub is_order_change: bool,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MaterialDropRecord {
    pub id: String,
    pub name: String,
    pub aliases: Vec<String>,
    pub tier: String,
    pub best_quest_cn: String,
    pub chapter: String,
    pub ap_per_drop: f32,
    pub drop_rate_percent: f32,
    pub secondary_quest_cn: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ActiveTaskType {
    Idle,
    BattleFarming,
    Lottery,
    FpGacha,
    CeBomb,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatusSnapshot {
    #[serde(default)]
    pub device_serial: Option<String>,
    pub task_type: ActiveTaskType,
    pub paused: bool,
    pub current_wave: u8,
    pub current_turn: u8,
    pub completed_runs: u32,
    pub target_runs: u32,
    pub apples_used: u32,
    pub ce_drops_count: u32,
    pub lottery_spins: u32,
    pub boxes_reset: u32,
    pub fp_ten_pulls: u32,
    pub ce_bomb_batches_done: u32,
    pub last_detected_screen: GameScreenKind,
    pub current_step_text: String,
    pub elapsed_seconds: u64,
    pub active_frontline: [Option<String>; 3],
}

impl Default for EngineStatusSnapshot {
    fn default() -> Self {
        Self {
            device_serial: None,
            task_type: ActiveTaskType::Idle,
            paused: false,
            current_wave: 1,
            current_turn: 1,
            completed_runs: 0,
            target_runs: 0,
            apples_used: 0,
            ce_drops_count: 0,
            lottery_spins: 0,
            boxes_reset: 0,
            fp_ten_pulls: 0,
            ce_bomb_batches_done: 0,
            last_detected_screen: GameScreenKind::Unknown,
            current_step_text: "待命 · 连接 MuMu模拟器Pro 或 BlueStacks 后即可启动".to_string(),
            elapsed_seconds: 0,
            active_frontline: [None, None, None],
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineLogEntry {
    pub id: u64,
    #[serde(default)]
    pub device_serial: Option<String>,
    pub timestamp: String,
    pub level: String,
    pub module: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TurnCheckpoint {
    #[serde(default)]
    pub device_serial: Option<String>,
    pub preset_id: String,
    pub current_turn: u8,
    pub detected_wave: u8,
    pub screen: GameScreenKind,
    pub np_bars: [u8; 3],
    pub detected_cards: Vec<DetectedCardInfo>,
    pub active_frontline: [Option<String>; 3],
    pub reason: String,
    pub timestamp: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibrationPoint {
    pub label: String,
    pub x: i32,
    pub y: i32,
    pub group: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibrationRect {
    pub label: String,
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
    pub group: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalibrationOverlay {
    pub screen: GameScreenKind,
    pub points: Vec<CalibrationPoint>,
    pub rects: Vec<CalibrationRect>,
}
