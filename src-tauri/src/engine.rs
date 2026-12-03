use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::Local;
use tauri::{AppHandle, Emitter};
use tokio::time::sleep;

use crate::adb::{AdbController, MOCK_SERIAL};
use crate::models::{
    ActiveTaskType, AppSettings, BattlePreset, CommandSpellKind, EngineLogEntry,
    EngineStatusSnapshot, FpCeConfig, FpCeSubMode, GameScreenKind, LotteryConfig,
    SupportRecognitionMode, WaveAction,
};
use crate::storage::AppStorage;
use crate::vision::{
    analyze_command_cards, analyze_np_bars, apply_rotation, classify_screen, crop_ref_roi,
    detect_active_viewport, detect_ce_drop_on_result, detect_mlb_star, detect_skill_level_10,
    map_ref_to_device, match_template_ncc, pick_command_cards, FgoCoords,
};

pub struct AutomationEngine {
    pub status: Mutex<EngineStatusSnapshot>,
    pub logs: Mutex<Vec<EngineLogEntry>>,
    log_seq: AtomicU64,
    stop_flag: AtomicBool,
    pause_flag: AtomicBool,
}

impl Default for AutomationEngine {
    fn default() -> Self {
        Self {
            status: Mutex::new(EngineStatusSnapshot::default()),
            logs: Mutex::new(Vec::with_capacity(256)),
            log_seq: AtomicU64::new(1),
            stop_flag: AtomicBool::new(false),
            pause_flag: AtomicBool::new(false),
        }
    }
}

impl AutomationEngine {
    pub fn get_status(&self) -> EngineStatusSnapshot {
        self.status.lock().unwrap().clone()
    }

    pub fn get_logs(&self) -> Vec<EngineLogEntry> {
        self.logs.lock().unwrap().clone()
    }

    pub fn clear_logs(&self) {
        self.logs.lock().unwrap().clear();
    }

    pub fn request_stop(&self, app: Option<&AppHandle>) {
        self.stop_flag.store(true, Ordering::SeqCst);
        self.pause_flag.store(false, Ordering::SeqCst);
        {
            let mut st = self.status.lock().unwrap();
            st.paused = false;
            st.current_step_text = "正在安全停止当前任务...".to_string();
        }
        self.push_log(app, "WARN", "Engine", "收到停止指令，将在当前原子动作完成后终止");
        self.emit_status(app);
    }

    pub fn toggle_pause(&self, app: Option<&AppHandle>) -> bool {
        let next = !self.pause_flag.load(Ordering::SeqCst);
        self.pause_flag.store(next, Ordering::SeqCst);
        {
            let mut st = self.status.lock().unwrap();
            st.paused = next;
            st.current_step_text = if next {
                "已暂停 — 点击继续恢复执行".to_string()
            } else {
                "恢复运行中...".to_string()
            };
        }
        self.push_log(
            app,
            "INFO",
            "Engine",
            if next { "任务已暂停" } else { "任务已恢复执行" },
        );
        self.emit_status(app);
        next
    }

    pub fn is_busy(&self) -> bool {
        self.status.lock().unwrap().task_type != ActiveTaskType::Idle
    }

    pub fn push_log(&self, app: Option<&AppHandle>, level: &str, module: &str, msg: impl Into<String>) {
        let entry = EngineLogEntry {
            id: self.log_seq.fetch_add(1, Ordering::Relaxed),
            timestamp: Local::now().format("%H:%M:%S%.3f").to_string(),
            level: level.to_string(),
            module: module.to_string(),
            message: msg.into(),
        };
        {
            let mut logs = self.logs.lock().unwrap();
            logs.push(entry.clone());
            if logs.len() > 400 {
                let drain_n = logs.len() - 400;
                logs.drain(0..drain_n);
            }
        }
        if let Some(handle) = app {
            let _ = handle.emit("engine://log", &entry);
        }
    }

    pub fn emit_status(&self, app: Option<&AppHandle>) {
        if let Some(handle) = app {
            let snap = self.get_status();
            let _ = handle.emit("engine://status", &snap);
        }
    }

    async fn wait_or_abort(&self, ms: u64, started: Instant, app: Option<&AppHandle>) -> bool {
        let step_ms = 80u64;
        let mut waited = 0u64;
        while waited < ms {
            if self.stop_flag.load(Ordering::SeqCst) {
                return false;
            }
            while self.pause_flag.load(Ordering::SeqCst) {
                if self.stop_flag.load(Ordering::SeqCst) {
                    return false;
                }
                sleep(Duration::from_millis(120)).await;
            }
            let chunk = (ms - waited).min(step_ms);
            sleep(Duration::from_millis(chunk)).await;
            waited += chunk;
        }
        {
            let mut st = self.status.lock().unwrap();
            st.elapsed_seconds = started.elapsed().as_secs();
        }
        self.emit_status(app);
        !self.stop_flag.load(Ordering::SeqCst)
    }

    async fn tap_ref(
        &self,
        adb: &AdbController,
        settings: &AppSettings,
        viewport: &crate::models::ViewportInfo,
        rx: i32,
        ry: i32,
    ) -> Result<(), String> {
        let (dx, dy) = map_ref_to_device(
            rx,
            ry,
            viewport,
            settings.screen_rotation,
            settings.anti_detect_jitter,
        );
        adb.tap(&settings.custom_adb_path, dx, dy).await
    }

    /// Start automated quest farming (`自动刷本`) in a background Tokio task.
    pub fn spawn_battle_farming(
        engine: Arc<Self>,
        adb: Arc<AdbController>,
        storage: AppStorage,
        preset: BattlePreset,
        app: AppHandle,
    ) -> Result<(), String> {
        if engine.is_busy() {
            return Err("当前已有自动化任务正在运行，请先停止后再启动".to_string());
        }

        engine.stop_flag.store(false, Ordering::SeqCst);
        engine.pause_flag.store(false, Ordering::SeqCst);

        let frontline_names = [
            preset
                .party
                .first()
                .and_then(|x| x.as_ref())
                .map(|s| s.servant_name.clone()),
            preset
                .party
                .get(1)
                .and_then(|x| x.as_ref())
                .map(|s| s.servant_name.clone()),
            preset
                .party
                .get(2)
                .and_then(|x| x.as_ref())
                .map(|s| s.servant_name.clone()),
        ];

        {
            let mut st = engine.status.lock().unwrap();
            *st = EngineStatusSnapshot {
                task_type: ActiveTaskType::BattleFarming,
                paused: false,
                current_wave: 1,
                current_turn: 1,
                completed_runs: 0,
                target_runs: preset.loop_policy.target_runs,
                apples_used: 0,
                ce_drops_count: 0,
                lottery_spins: 0,
                boxes_reset: 0,
                fp_ten_pulls: 0,
                ce_bomb_batches_done: 0,
                last_detected_screen: GameScreenKind::Unknown,
                current_step_text: format!("启动预设「{}」", preset.name),
                elapsed_seconds: 0,
                active_frontline: frontline_names,
            };
        }
        engine.emit_status(Some(&app));
        engine.push_log(
            Some(&app),
            "INFO",
            "Battle",
            format!(
                "开始自动刷本：预设「{}」，目标周回 {} 次",
                preset.name,
                if preset.loop_policy.target_runs == 0 {
                    "无限".to_string()
                } else {
                    preset.loop_policy.target_runs.to_string()
                }
            ),
        );

        tokio::spawn(async move {
            let started = Instant::now();
            let settings = storage.load_settings();
            let is_mock = adb.get_active_serial().as_deref() == Some(MOCK_SERIAL);
            let pace_scale = if is_mock { 0.35 } else { 1.0 };
            let scaled_ms = |ms: u64| ((ms as f64 * pace_scale).round() as u64).max(60);

            // Runtime party tracking across waves (supports Order Change & Arash/Chen Gong exits)
            let mut runtime_party = preset.party.clone();
            runtime_party.resize(6, None);
            let mut speed_configured = false;
            let mut executed_waves = [false; 3];
            let mut wave_turn_counts = [0u8; 3];
            let mut draining_final_ap = false;

            loop {
                if !engine.wait_or_abort(scaled_ms(220), started, Some(&app)).await {
                    break;
                }

                if settings.auto_restart_on_crash {
                    let _ = adb
                        .check_or_relaunch_fgo(
                            &settings.custom_adb_path,
                            settings.server_region,
                            true,
                        )
                        .await;
                }

                let raw_frame = match adb.capture_screen(&settings.custom_adb_path).await {
                    Ok(img) => apply_rotation(img, settings.screen_rotation).to_rgba8(),
                    Err(err) => {
                        engine.push_log(Some(&app), "ERROR", "ADB", format!("抓屏异常: {}", err));
                        if !engine.wait_or_abort(1200, started, Some(&app)).await {
                            break;
                        }
                        continue;
                    }
                };

                let vp = detect_active_viewport(&raw_frame, settings.notch_adaptation);
                let (screen, detected_wave) = classify_screen(&raw_frame, &vp);

                {
                    let mut st = engine.status.lock().unwrap();
                    st.last_detected_screen = screen;
                    st.current_wave = detected_wave;
                }
                engine.emit_status(Some(&app));

                match screen {
                    GameScreenKind::NetworkRetryPopup => {
                        if settings.auto_reconnect {
                            engine.push_log(
                                Some(&app),
                                "WARN",
                                "Network",
                                "检测到网络波动弹窗，执行伪断线自动重试",
                            );
                            let (rx, ry) = FgoCoords::network_retry_btn();
                            let _ = engine.tap_ref(&adb, &settings, &vp, rx, ry).await;
                            let _ = engine.wait_or_abort(scaled_ms(900), started, Some(&app)).await;
                        }
                    }

                    GameScreenKind::SupportSelect => {
                        // Reset per-quest wave trackers & party state at start of each quest
                        runtime_party = preset.party.clone();
                        runtime_party.resize(6, None);
                        executed_waves = [false; 3];
                        wave_turn_counts = [0; 3];
                        update_frontline_snapshot(&engine, &runtime_party, Some(&app));

                        engine.set_step("助战识别中：匹配目标职阶、从者与礼装...", Some(&app));
                        let ok = select_support_flow(
                            &engine,
                            &adb,
                            &storage,
                            &settings,
                            &preset,
                            started,
                            pace_scale,
                            &app,
                        )
                        .await;
                        if !ok {
                            engine.push_log(
                                Some(&app),
                                "ERROR",
                                "Support",
                                "未能找到符合条件的助战，自动停止刷本以防空转",
                            );
                            break;
                        }
                    }

                    GameScreenKind::PartyConfirm => {
                        engine.set_step("确认编队 — 点击「开始任务」", Some(&app));
                        engine.push_log(Some(&app), "ACTION", "Battle", "编队确认完毕，进入关卡");
                        let (sx, sy) = FgoCoords::party_start_quest_btn();
                        let _ = engine.tap_ref(&adb, &settings, &vp, sx, sy).await;
                        let _ = engine
                            .wait_or_abort(scaled_ms(1100), started, Some(&app))
                            .await;
                    }

                    GameScreenKind::BattleReady => {
                        let w_idx = (detected_wave.clamp(1, 3) - 1) as usize;
                        wave_turn_counts[w_idx] = wave_turn_counts[w_idx].saturating_add(1);
                        let turn_in_wave = wave_turn_counts[w_idx];

                        {
                            let mut st = engine.status.lock().unwrap();
                            st.current_wave = detected_wave;
                            st.current_turn = turn_in_wave;
                        }

                        if settings.auto_set_speed && !speed_configured {
                            engine.push_log(
                                Some(&app),
                                "ACTION",
                                "Battle",
                                "首次进本调速：检查并开启二倍速模式",
                            );
                            let (bx, by) = FgoCoords::battle_speed_btn();
                            let _ = engine.tap_ref(&adb, &settings, &vp, bx, by).await;
                            speed_configured = true;
                            let _ = engine
                                .wait_or_abort(scaled_ms(300), started, Some(&app))
                                .await;
                        }

                        let wave_plan = &preset.waves[w_idx];
                        if !executed_waves[w_idx] {
                            engine.set_step(
                                &format!("Wave {}/3 · 执行预设技能序列", detected_wave),
                                Some(&app),
                            );
                            engine.push_log(
                                Some(&app),
                                "INFO",
                                "Wave",
                                format!(
                                    "进入第 {} 面，共编排 {} 步技能指令",
                                    detected_wave,
                                    wave_plan.actions.len()
                                ),
                            );

                            for action in &wave_plan.actions {
                                if !execute_single_wave_action(
                                    &engine,
                                    &adb,
                                    &settings,
                                    &vp,
                                    action,
                                    &mut runtime_party,
                                    started,
                                    pace_scale,
                                    &app,
                                )
                                .await
                                {
                                    break;
                                }
                            }
                            executed_waves[w_idx] = true;
                        } else {
                            engine.set_step(
                                &format!(
                                    "Wave {}/3 · 第 {} 回合平A补刀",
                                    detected_wave, turn_in_wave
                                ),
                                Some(&app),
                            );
                            engine.push_log(
                                Some(&app),
                                "INFO",
                                "Cleanup",
                                format!(
                                    "第 {} 面敌人残留（或战续触发），执行第 {} 回合补刀",
                                    detected_wave, turn_in_wave
                                ),
                            );
                        }

                        if engine.stop_flag.load(Ordering::SeqCst) {
                            break;
                        }

                        // Tap Attack button to open NP + Command Cards
                        let (ax, ay) = FgoCoords::battle_attack_btn();
                        let _ = engine.tap_ref(&adb, &settings, &vp, ax, ay).await;
                        let _ = engine
                            .wait_or_abort(scaled_ms(520), started, Some(&app))
                            .await;
                    }

                    GameScreenKind::BattleCardSelect => {
                        let w_idx = (detected_wave.clamp(1, 3) - 1) as usize;
                        let wave_plan = &preset.waves[w_idx];
                        let is_first_turn_of_wave = wave_turn_counts[w_idx] <= 1;

                        let np_bars = analyze_np_bars(&raw_frame, &vp);
                        let detected_cards = analyze_command_cards(&raw_frame, &vp);
                        let mut cards_selected = 0usize;

                        if is_first_turn_of_wave {
                            for np_cmd in &wave_plan.noble_phantasms {
                                let slot_i = np_cmd.slot.clamp(1, 3) as usize - 1;
                                let gauge = np_bars[slot_i];
                                if np_cmd.check_np_gauge && gauge < np_cmd.min_np_percent {
                                    engine.push_log(
                                        Some(&app),
                                        "WARN",
                                        "NP",
                                        format!(
                                            "{}号位当前识别 NP={}%, 未达设定阈值 {}%（请确认未开启战斗字幕遮挡），尝试补点宝具卡",
                                            np_cmd.slot, gauge, np_cmd.min_np_percent
                                        ),
                                    );
                                }
                                let (nx, ny) = FgoCoords::np_card(np_cmd.slot);
                                let _ = engine.tap_ref(&adb, &settings, &vp, nx, ny).await;
                                engine.push_log(
                                    Some(&app),
                                    "ACTION",
                                    "NP",
                                    format!("释放 {} 号位宝具卡 (NP识别: {}%)", np_cmd.slot, gauge),
                                );
                                cards_selected += 1;

                                // Handle sacrifice exit (Arash self-sacrifice or Chen Gong sacrificing slot 1)
                                handle_np_sacrifice_rotation(
                                    &engine,
                                    &mut runtime_party,
                                    np_cmd.slot,
                                    Some(&app),
                                );

                                let _ = engine
                                    .wait_or_abort(scaled_ms(220), started, Some(&app))
                                    .await;
                                if cards_selected >= 3 {
                                    break;
                                }
                            }
                        }

                        let needed = 3usize.saturating_sub(cards_selected);
                        let chosen =
                            pick_command_cards(&detected_cards, &wave_plan.card_strategy, needed);
                        for c_idx in chosen {
                            let (cx, cy) = FgoCoords::command_card(c_idx);
                            let _ = engine.tap_ref(&adb, &settings, &vp, cx, cy).await;
                            let card_meta = detected_cards
                                .iter()
                                .find(|c| c.index == c_idx)
                                .map(|c| {
                                    format!(
                                        "{:?}{}",
                                        c.color,
                                        if c.is_weak { "·克制" } else { "" }
                                    )
                                })
                                .unwrap_or_else(|| "指令卡".to_string());
                            engine.push_log(
                                Some(&app),
                                "ACTION",
                                "Card",
                                format!("出牌：第 {} 张指令卡 ({})", c_idx, card_meta),
                            );
                            let _ = engine
                                .wait_or_abort(scaled_ms(210), started, Some(&app))
                                .await;
                        }

                        engine.set_step("宝具与指令卡连锁结算中...", Some(&app));
                        let _ = engine
                            .wait_or_abort(scaled_ms(1400), started, Some(&app))
                            .await;
                    }

                    GameScreenKind::BattleResultBond => {
                        engine.set_step("战斗胜利 — 点击跳过羁绊与御主经验结算", Some(&app));
                        let (rx, ry) = FgoCoords::result_tap_next();
                        let _ = engine.tap_ref(&adb, &settings, &vp, rx, ry).await;
                        let _ = engine
                            .wait_or_abort(scaled_ms(550), started, Some(&app))
                            .await;
                    }

                    GameScreenKind::BattleResultDrops => {
                        if detect_ce_drop_on_result(&raw_frame, &vp) {
                            let drops = {
                                let mut st = engine.status.lock().unwrap();
                                st.ce_drops_count += 1;
                                st.ce_drops_count
                            };
                            engine.push_log(
                                Some(&app),
                                "MATCH",
                                "Drop",
                                format!("检测到彩虹礼装掉落！累计掉落 {} 张", drops),
                            );
                        }
                        let (rx, ry) = FgoCoords::result_tap_next();
                        let _ = engine.tap_ref(&adb, &settings, &vp, rx, ry).await;
                        let _ = engine
                            .wait_or_abort(scaled_ms(650), started, Some(&app))
                            .await;
                    }

                    GameScreenKind::RepeatQuestPopup => {
                        let (done_runs, ce_drops) = {
                            let mut st = engine.status.lock().unwrap();
                            st.completed_runs += 1;
                            (st.completed_runs, st.ce_drops_count)
                        };
                        engine.emit_status(Some(&app));
                        engine.push_log(
                            Some(&app),
                            "INFO",
                            "Loop",
                            format!("已完成第 {} 次刷本周回", done_runs),
                        );

                        if preset.loop_policy.stop_on_ce_drops > 0
                            && ce_drops >= preset.loop_policy.stop_on_ce_drops
                        {
                            engine.push_log(
                                Some(&app),
                                "INFO",
                                "Loop",
                                format!(
                                    "礼装掉落已达设定上限 ({}/{})，刷本圆满完成！",
                                    ce_drops, preset.loop_policy.stop_on_ce_drops
                                ),
                            );
                            break;
                        }

                        let target = preset.loop_policy.target_runs;
                        if target > 0 && done_runs >= target {
                            if preset.loop_policy.clear_final_ap || settings.clear_remaining_ap {
                                draining_final_ap = true;
                                engine.push_log(
                                    Some(&app),
                                    "INFO",
                                    "Loop",
                                    "目标次数已达成，已开启「自动清空最后一管体力」，继续消耗自然体力（不再吃苹果）",
                                );
                            } else {
                                engine.push_log(
                                    Some(&app),
                                    "INFO",
                                    "Loop",
                                    format!("已达到设定周回次数 ({}/{})，自动停止", done_runs, target),
                                );
                                break;
                            }
                        }

                        engine.set_step("点击「连续出击」进入下一轮", Some(&app));
                        let (cx, cy) = FgoCoords::repeat_quest_confirm();
                        let _ = engine.tap_ref(&adb, &settings, &vp, cx, cy).await;
                        let _ = engine
                            .wait_or_abort(scaled_ms(850), started, Some(&app))
                            .await;
                    }

                    GameScreenKind::ApRefillPopup => {
                        if draining_final_ap || preset.loop_policy.apple_types.is_empty() {
                            engine.push_log(
                                Some(&app),
                                "INFO",
                                "AP",
                                "体力已耗尽（未允许补充苹果或最后一管体力已清空），停止刷本",
                            );
                            break;
                        }

                        let chosen_apple = preset.loop_policy.apple_types[0];
                        let (ax, ay) =
                            FgoCoords::apple_option(chosen_apple, settings.server_region);
                        let _ = engine.tap_ref(&adb, &settings, &vp, ax, ay).await;
                        let _ = engine
                            .wait_or_abort(scaled_ms(400), started, Some(&app))
                            .await;
                        let (cx, cy) = FgoCoords::apple_confirm_btn();
                        let _ = engine.tap_ref(&adb, &settings, &vp, cx, cy).await;

                        {
                            let mut st = engine.status.lock().unwrap();
                            st.apples_used += 1;
                        }
                        engine.push_log(
                            Some(&app),
                            "ACTION",
                            "AP",
                            format!("体力不足，自动使用 {:?} 补充体力", chosen_apple),
                        );
                        let _ = engine
                            .wait_or_abort(scaled_ms(850), started, Some(&app))
                            .await;
                    }

                    _ => {
                        engine.set_step("等待战斗加载或过场动画结束...", Some(&app));
                        let _ = engine
                            .wait_or_abort(scaled_ms(600), started, Some(&app))
                            .await;
                    }
                }
            }

            {
                let mut st = engine.status.lock().unwrap();
                st.task_type = ActiveTaskType::Idle;
                st.paused = false;
                st.current_step_text = "刷本任务已结束，待命中".to_string();
            }
            engine.emit_status(Some(&app));
            engine.push_log(Some(&app), "INFO", "Battle", "自动刷本引擎已安全退出");
        });

        Ok(())
    }

    /// Start 摸兔兔 (Infinite Lottery & Present Box handling).
    pub fn spawn_lottery(
        engine: Arc<Self>,
        adb: Arc<AdbController>,
        storage: AppStorage,
        config: LotteryConfig,
        app: AppHandle,
    ) -> Result<(), String> {
        if engine.is_busy() {
            return Err("当前已有任务正在运行".to_string());
        }
        engine.stop_flag.store(false, Ordering::SeqCst);
        engine.pause_flag.store(false, Ordering::SeqCst);

        if adb.get_active_serial().as_deref() == Some(MOCK_SERIAL) {
            adb.set_mock_scene(GameScreenKind::LotteryScreen, 1);
        }

        {
            let mut st = engine.status.lock().unwrap();
            *st = EngineStatusSnapshot {
                task_type: ActiveTaskType::Lottery,
                current_step_text: "摸兔兔运行中：无限池高速连抽".to_string(),
                target_runs: config.target_boxes,
                ..EngineStatusSnapshot::default()
            };
        }
        engine.emit_status(Some(&app));
        engine.push_log(
            Some(&app),
            "INFO",
            "Lottery",
            format!(
                "启动「摸兔兔」无限池连抽：目标 {} 池，单次 {} 连",
                config.target_boxes, config.spins_per_click
            ),
        );

        tokio::spawn(async move {
            let started = Instant::now();
            let settings = storage.load_settings();
            let mut taps_in_current_box = 0u32;

            loop {
                if !engine.wait_or_abort(240, started, Some(&app)).await {
                    break;
                }

                let frame = match adb.capture_screen(&settings.custom_adb_path).await {
                    Ok(img) => apply_rotation(img, settings.screen_rotation).to_rgba8(),
                    Err(e) => {
                        engine.push_log(Some(&app), "ERROR", "Lottery", e);
                        break;
                    }
                };
                let vp = detect_active_viewport(&frame, settings.notch_adaptation);
                let (screen, _) = classify_screen(&frame, &vp);

                if screen == GameScreenKind::PresentBoxFullPopup && config.stop_on_present_box_full {
                    engine.push_log(
                        Some(&app),
                        "WARN",
                        "Lottery",
                        "检测到礼物盒或灵基保管室已满！为防止浪费自动停止摸兔兔",
                    );
                    break;
                }

                // Rapid multi-tap spin button
                let (sx, sy) = FgoCoords::lottery_spin_btn();
                for _ in 0..3 {
                    let _ = engine.tap_ref(&adb, &settings, &vp, sx, sy).await;
                    sleep(Duration::from_millis(95)).await;
                }
                taps_in_current_box += 1;

                {
                    let mut st = engine.status.lock().unwrap();
                    st.lottery_spins += config.spins_per_click;
                }
                engine.emit_status(Some(&app));

                // Check if pool should be reset (every ~3 batches of 100 spins = 300 items per box)
                let needed_batches = (300 / config.spins_per_click.max(10)).max(1);
                if taps_in_current_box >= needed_batches || config.reset_on_grand_prize {
                    taps_in_current_box = 0;
                    let (rx, ry) = FgoCoords::lottery_reset_btn();
                    let _ = engine.tap_ref(&adb, &settings, &vp, rx, ry).await;
                    let _ = engine.wait_or_abort(350, started, Some(&app)).await;
                    let (cx, cy) = FgoCoords::lottery_reset_confirm();
                    let _ = engine.tap_ref(&adb, &settings, &vp, cx, cy).await;
                    let _ = engine.wait_or_abort(450, started, Some(&app)).await;
                    let ( kx, ky) = FgoCoords::lottery_reset_close();
                    let _ = engine.tap_ref(&adb, &settings, &vp, kx, ky).await;

                    let boxes = {
                        let mut st = engine.status.lock().unwrap();
                        st.boxes_reset += 1;
                        st.completed_runs = st.boxes_reset;
                        st.boxes_reset
                    };
                    engine.push_log(
                        Some(&app),
                        "ACTION",
                        "Lottery",
                        format!("已完成并重置第 {} 池奖池", boxes),
                    );

                    if config.target_boxes > 0 && boxes >= config.target_boxes {
                        engine.push_log(
                            Some(&app),
                            "INFO",
                            "Lottery",
                            format!("已搬空设定目标 {} 池，摸兔兔完成！", boxes),
                        );
                        break;
                    }
                }
            }

            {
                let mut st = engine.status.lock().unwrap();
                st.task_type = ActiveTaskType::Idle;
                st.current_step_text = "摸兔兔已结束".to_string();
            }
            engine.emit_status(Some(&app));
        });

        Ok(())
    }

    /// Start 搓丸子 (Friend Point Gacha auto-pull OR Craft Essence Bomb auto-feed).
    pub fn spawn_fp_or_ce_bomb(
        engine: Arc<Self>,
        adb: Arc<AdbController>,
        storage: AppStorage,
        config: FpCeConfig,
        app: AppHandle,
    ) -> Result<(), String> {
        if engine.is_busy() {
            return Err("当前已有任务正在运行".to_string());
        }
        engine.stop_flag.store(false, Ordering::SeqCst);
        engine.pause_flag.store(false, Ordering::SeqCst);

        let task_type = match config.mode {
            FpCeSubMode::FpGacha => ActiveTaskType::FpGacha,
            FpCeSubMode::CeBomb => ActiveTaskType::CeBomb,
        };

        if adb.get_active_serial().as_deref() == Some(MOCK_SERIAL) {
            adb.set_mock_scene(
                match config.mode {
                    FpCeSubMode::FpGacha => GameScreenKind::FpGachaScreen,
                    FpCeSubMode::CeBomb => GameScreenKind::CeEnhanceScreen,
                },
                1,
            );
        }

        {
            let mut st = engine.status.lock().unwrap();
            *st = EngineStatusSnapshot {
                task_type,
                target_runs: match config.mode {
                    FpCeSubMode::FpGacha => config.target_ten_pulls,
                    FpCeSubMode::CeBomb => config.ce_bomb_batches,
                },
                current_step_text: match config.mode {
                    FpCeSubMode::FpGacha => "友情池自动十连召唤中...".to_string(),
                    FpCeSubMode::CeBomb => "礼装丸子流水线强化合成中...".to_string(),
                },
                ..EngineStatusSnapshot::default()
            };
        }
        engine.emit_status(Some(&app));

        tokio::spawn(async move {
            let started = Instant::now();
            let settings = storage.load_settings();

            match config.mode {
                FpCeSubMode::FpGacha => {
                    engine.push_log(
                        Some(&app),
                        "INFO",
                        "FPGacha",
                        format!("开始自动抽取友情池：目标 {} 次十连", config.target_ten_pulls),
                    );

                    loop {
                        if !engine.wait_or_abort(320, started, Some(&app)).await {
                            break;
                        }
                        let frame = match adb.capture_screen(&settings.custom_adb_path).await {
                            Ok(img) => apply_rotation(img, settings.screen_rotation).to_rgba8(),
                            Err(e) => {
                                engine.push_log(Some(&app), "ERROR", "FPGacha", e);
                                break;
                            }
                        };
                        let vp = detect_active_viewport(&frame, settings.notch_adaptation);

                        let (bx, by) = FgoCoords::fp_continue_summon_btn();
                        let _ = engine.tap_ref(&adb, &settings, &vp, bx, by).await;
                        let _ = engine.wait_or_abort(240, started, Some(&app)).await;
                        let (cx, cy) = FgoCoords::fp_summon_confirm_btn();
                        let _ = engine.tap_ref(&adb, &settings, &vp, cx, cy).await;
                        let _ = engine.wait_or_abort(450, started, Some(&app)).await;
                        // Tap center-right twice to skip summon animation
                        let _ = engine.tap_ref(&adb, &settings, &vp, 1520, 540).await;
                        let _ = engine.wait_or_abort(260, started, Some(&app)).await;
                        let _ = engine.tap_ref(&adb, &settings, &vp, 1520, 540).await;

                        let pulls = {
                            let mut st = engine.status.lock().unwrap();
                            st.fp_ten_pulls += 1;
                            st.completed_runs = st.fp_ten_pulls;
                            st.fp_ten_pulls
                        };
                        engine.push_log(
                            Some(&app),
                            "ACTION",
                            "FPGacha",
                            format!("已完成第 {} 次友情十连召唤", pulls),
                        );

                        if config.target_ten_pulls > 0 && pulls >= config.target_ten_pulls {
                            engine.push_log(
                                Some(&app),
                                "INFO",
                                "FPGacha",
                                "已达到目标友情十连次数，自动停止",
                            );
                            break;
                        }
                    }
                }
                FpCeSubMode::CeBomb => {
                    engine.push_log(
                        Some(&app),
                        "INFO",
                        "CEBomb",
                        format!(
                            "开始自动搓丸子（概念礼装批量喂卡）：共 {} 轮，每轮框选 {} 行",
                            config.ce_bomb_batches, config.swipe_rows_count
                        ),
                    );

                    for batch in 1..=config.ce_bomb_batches.max(1) {
                        if !engine.wait_or_abort(350, started, Some(&app)).await {
                            break;
                        }
                        let frame = match adb.capture_screen(&settings.custom_adb_path).await {
                            Ok(img) => apply_rotation(img, settings.screen_rotation).to_rgba8(),
                            Err(e) => {
                                engine.push_log(Some(&app), "ERROR", "CEBomb", e);
                                break;
                            }
                        };
                        let vp = detect_active_viewport(&frame, settings.notch_adaptation);

                        // Open fodder material grid
                        let _ = engine.tap_ref(&adb, &settings, &vp, 1180, 420).await;
                        let _ = engine.wait_or_abort(420, started, Some(&app)).await;

                        // Drag-select across fodder rows (FGO built-in drag multi-select)
                        let end_y = 290 + (config.swipe_rows_count.clamp(1, 4) as i32 - 1) * 185;
                        let (sx1, sy1) =
                            map_ref_to_device(460, 290, &vp, settings.screen_rotation, false);
                        let (sx2, sy2) =
                            map_ref_to_device(1580, end_y, &vp, settings.screen_rotation, false);
                        let _ = adb
                            .swipe(&settings.custom_adb_path, sx1, sy1, sx2, sy2, 550)
                            .await;
                        let _ = engine.wait_or_abort(350, started, Some(&app)).await;

                        // Confirm selection -> Enhance -> Confirm -> Tap skip animation
                        let _ = engine.tap_ref(&adb, &settings, &vp, 1690, 1005).await;
                        let _ = engine.wait_or_abort(380, started, Some(&app)).await;
                        let _ = engine.tap_ref(&adb, &settings, &vp, 1690, 1005).await;
                        let _ = engine.wait_or_abort(320, started, Some(&app)).await;
                        let _ = engine.tap_ref(&adb, &settings, &vp, 1245, 838).await;
                        let _ = engine.wait_or_abort(650, started, Some(&app)).await;
                        let _ = engine.tap_ref(&adb, &settings, &vp, 960, 540).await;

                        {
                            let mut st = engine.status.lock().unwrap();
                            st.ce_bomb_batches_done = batch;
                            st.completed_runs = batch;
                        }
                        engine.push_log(
                            Some(&app),
                            "ACTION",
                            "CEBomb",
                            format!("已完成第 {}/{} 批礼装狗粮吞噬合成", batch, config.ce_bomb_batches),
                        );
                    }
                }
            }

            {
                let mut st = engine.status.lock().unwrap();
                st.task_type = ActiveTaskType::Idle;
                st.current_step_text = "搓丸子任务已完成".to_string();
            }
            engine.emit_status(Some(&app));
        });

        Ok(())
    }

    fn set_step(&self, text: &str, app: Option<&AppHandle>) {
        {
            let mut st = self.status.lock().unwrap();
            st.current_step_text = text.to_string();
        }
        self.emit_status(app);
    }
}

fn update_frontline_snapshot(
    engine: &AutomationEngine,
    party: &[Option<crate::models::PartySlotConfig>],
    app: Option<&AppHandle>,
) {
    {
        let mut st = engine.status.lock().unwrap();
        st.active_frontline = [
            party.first().and_then(|s| s.as_ref()).map(|p| p.servant_name.clone()),
            party.get(1).and_then(|s| s.as_ref()).map(|p| p.servant_name.clone()),
            party.get(2).and_then(|s| s.as_ref()).map(|p| p.servant_name.clone()),
        ];
    }
    engine.emit_status(app);
}

#[allow(clippy::too_many_arguments)]
async fn execute_single_wave_action(
    engine: &AutomationEngine,
    adb: &AdbController,
    settings: &AppSettings,
    vp: &crate::models::ViewportInfo,
    action: &WaveAction,
    runtime_party: &mut [Option<crate::models::PartySlotConfig>],
    started: Instant,
    pace_scale: f64,
    app: &AppHandle,
) -> bool {
    let delay = ((settings.action_delay_ms as f64 * pace_scale).round() as u64).max(80);

    match action {
        WaveAction::ServantSkill {
            actor_slot,
            skill_index,
            target_slot,
            choice_index,
            note,
            ..
        } => {
            let (sx, sy) = FgoCoords::servant_skill(*actor_slot, *skill_index);
            let _ = engine.tap_ref(adb, settings, vp, sx, sy).await;
            if !engine.wait_or_abort(220, started, Some(app)).await {
                return false;
            }
            if let Some(choice) = choice_index {
                let (cx, cy) = FgoCoords::skill_sub_choice(*choice, 3);
                let _ = engine.tap_ref(adb, settings, vp, cx, cy).await;
                if !engine.wait_or_abort(220, started, Some(app)).await {
                    return false;
                }
            }
            if let Some(target) = target_slot {
                let (tx, ty) = FgoCoords::skill_target_ally(*target);
                let _ = engine.tap_ref(adb, settings, vp, tx, ty).await;
            }
            let target_str = target_slot
                .map(|t| format!(" → {}号位", t))
                .unwrap_or_default();
            let note_str = note
                .as_deref()
                .filter(|s| !s.is_empty())
                .map(|s| format!(" ({})", s))
                .unwrap_or_default();
            engine.push_log(
                Some(app),
                "ACTION",
                "Skill",
                format!(
                    "从者 {}号位 · 技能{}{}{}",
                    actor_slot, skill_index, target_str, note_str
                ),
            );
            engine.wait_or_abort(delay, started, Some(app)).await
        }

        WaveAction::MasterSkill {
            skill_index,
            target_slot,
            order_change,
            note,
            ..
        } => {
            let (mx, my) = FgoCoords::master_menu_btn();
            let _ = engine.tap_ref(adb, settings, vp, mx, my).await;
            if !engine.wait_or_abort(240, started, Some(app)).await {
                return false;
            }
            let (kx, ky) = FgoCoords::master_skill(*skill_index);
            let _ = engine.tap_ref(adb, settings, vp, kx, ky).await;
            if !engine.wait_or_abort(250, started, Some(app)).await {
                return false;
            }

            if let Some(swap) = order_change {
                let f = swap.front_slot.clamp(1, 3);
                let b = swap.back_slot.clamp(4, 6);
                let (fx, fy) = FgoCoords::order_change_slot(f);
                let (bx, by) = FgoCoords::order_change_slot(b);
                let (cx, cy) = FgoCoords::order_change_confirm();
                let _ = engine.tap_ref(adb, settings, vp, fx, fy).await;
                let _ = engine.wait_or_abort(180, started, Some(app)).await;
                let _ = engine.tap_ref(adb, settings, vp, bx, by).await;
                let _ = engine.wait_or_abort(180, started, Some(app)).await;
                let _ = engine.tap_ref(adb, settings, vp, cx, cy).await;

                // Swap slots in runtime_party so UI & subsequent wave tracking stay accurate
                runtime_party.swap((f - 1) as usize, (b - 1) as usize);
                update_frontline_snapshot(engine, runtime_party, Some(app));
                engine.push_log(
                    Some(app),
                    "ACTION",
                    "OrderChange",
                    format!("御主换人 (Order Change)：前排 {}号位 ↔ 后排 {}号位", f, b),
                );
                engine.wait_or_abort(delay + 350, started, Some(app)).await
            } else {
                if let Some(target) = target_slot {
                    let (tx, ty) = FgoCoords::skill_target_ally(*target);
                    let _ = engine.tap_ref(adb, settings, vp, tx, ty).await;
                }
                let note_str = note
                    .as_deref()
                    .filter(|s| !s.is_empty())
                    .map(|s| format!(" ({})", s))
                    .unwrap_or_default();
                engine.push_log(
                    Some(app),
                    "ACTION",
                    "Master",
                    format!("释放御主礼装 · 技能{}{}", skill_index, note_str),
                );
                engine.wait_or_abort(delay, started, Some(app)).await
            }
        }

        WaveAction::CommandSpell {
            spell_kind,
            target_slot,
            ..
        } => {
            let (cx, cy) = FgoCoords::command_spell_menu_btn();
            let _ = engine.tap_ref(adb, settings, vp, cx, cy).await;
            if !engine.wait_or_abort(240, started, Some(app)).await {
                return false;
            }
            let (ox, oy) = FgoCoords::command_spell_option(*spell_kind == CommandSpellKind::FullNp);
            let _ = engine.tap_ref(adb, settings, vp, ox, oy).await;
            let _ = engine.wait_or_abort(220, started, Some(app)).await;
            let (tx, ty) = FgoCoords::skill_target_ally(*target_slot);
            let _ = engine.tap_ref(adb, settings, vp, tx, ty).await;
            let _ = engine.wait_or_abort(220, started, Some(app)).await;
            let (kx, ky) = FgoCoords::command_spell_confirm();
            let _ = engine.tap_ref(adb, settings, vp, kx, ky).await;
            engine.push_log(
                Some(app),
                "ACTION",
                "Spell",
                format!(
                    "使用令咒（{}）→ {}号位",
                    if *spell_kind == CommandSpellKind::FullNp {
                        "宝具100%充能"
                    } else {
                        "HP全额回血"
                    },
                    target_slot
                ),
            );
            engine.wait_or_abort(delay + 200, started, Some(app)).await
        }

        WaveAction::TargetEnemy { enemy_index, .. } => {
            let (ex, ey) = FgoCoords::enemy_target(*enemy_index);
            let _ = engine.tap_ref(adb, settings, vp, ex, ey).await;
            engine.push_log(
                Some(app),
                "ACTION",
                "Target",
                format!("切换集火目标 → 敌方 {} 号位", enemy_index),
            );
            engine.wait_or_abort(180, started, Some(app)).await
        }
    }
}

fn handle_np_sacrifice_rotation(
    engine: &AutomationEngine,
    runtime_party: &mut [Option<crate::models::PartySlotConfig>],
    caster_slot: u8,
    app: Option<&AppHandle>,
) {
    let idx = caster_slot.clamp(1, 3) as usize - 1;
    let is_chen_gong = runtime_party[idx]
        .as_ref()
        .map(|s| s.servant_id == "svt_258" || s.servant_name.contains("陈宫"))
        .unwrap_or(false);
    let self_sacrifice = runtime_party[idx]
        .as_ref()
        .map(|s| s.sacrifice_exit && !s.has_guts)
        .unwrap_or(false);

    let vacated_idx = if is_chen_gong && idx != 0 {
        let left_has_guts = runtime_party[0]
            .as_ref()
            .map(|s| s.has_guts)
            .unwrap_or(false);
        if left_has_guts {
            engine.push_log(
                app,
                "INFO",
                "Party",
                "陈宫宝具触发左1号位战续状态，前排保持在场",
            );
            None
        } else {
            Some(0usize)
        }
    } else if self_sacrifice {
        Some(idx)
    } else {
        None
    };

    if let Some(v_idx) = vacated_idx {
        // Pull first occupied reserve slot from indices 3..6
        if let Some(sub_pos) = (3..runtime_party.len()).find(|&i| runtime_party[i].is_some()) {
            let incoming_name = runtime_party[sub_pos]
                .as_ref()
                .map(|s| s.servant_name.clone())
                .unwrap_or_default();
            runtime_party[v_idx] = runtime_party[sub_pos].take();
            // Shift remaining backline forward
            for k in sub_pos..(runtime_party.len() - 1) {
                runtime_party[k] = runtime_party[k + 1].take();
            }
            update_frontline_snapshot(engine, runtime_party, app);
            engine.push_log(
                app,
                "INFO",
                "Party",
                format!(
                    "前排 {}号位退场，后排替补「{}」自动补位上场",
                    v_idx + 1,
                    incoming_name
                ),
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn select_support_flow(
    engine: &AutomationEngine,
    adb: &AdbController,
    storage: &AppStorage,
    settings: &AppSettings,
    preset: &BattlePreset,
    started: Instant,
    pace_scale: f64,
    app: &AppHandle,
) -> bool {
    let sup = &preset.support;
    let svt_tpl = sup
        .servant_template_id
        .as_deref()
        .and_then(|id| storage.load_template_image(id));
    let ce_tpl = sup
        .ce_template_id
        .as_deref()
        .and_then(|id| storage.load_template_image(id));

    let scaled_ms = |ms: u64| ((ms as f64 * pace_scale).round() as u64).max(80);

    // Switch class tab first
    if let Ok(raw) = adb.capture_screen(&settings.custom_adb_path).await {
        let img = apply_rotation(raw, settings.screen_rotation).to_rgba8();
        let vp = detect_active_viewport(&img, settings.notch_adaptation);
        let (tx, ty) = FgoCoords::support_class_tab(sup.class_tab, sup.special_shift_adapt);
        let _ = engine.tap_ref(adb, settings, &vp, tx, ty).await;
        engine.push_log(
            Some(app),
            "ACTION",
            "Support",
            format!("切换助战职阶栏 → {:?}", sup.class_tab),
        );
        if !engine.wait_or_abort(scaled_ms(400), started, Some(app)).await {
            return false;
        }
    }

    for refresh_try in 0..=sup.max_refreshes {
        for scroll_try in 0..=sup.max_scrolls {
            if engine.stop_flag.load(Ordering::SeqCst) {
                return false;
            }
            let raw = match adb.capture_screen(&settings.custom_adb_path).await {
                Ok(i) => apply_rotation(i, settings.screen_rotation).to_rgba8(),
                Err(_) => return false,
            };
            let vp = detect_active_viewport(&raw, settings.notch_adaptation);

            if sup.recognition_mode == SupportRecognitionMode::NoneFirst {
                let (sx, sy) = FgoCoords::support_slot_center(0);
                let _ = engine.tap_ref(adb, settings, &vp, sx, sy).await;
                engine.push_log(
                    Some(app),
                    "MATCH",
                    "Support",
                    "助战模式「不识别」：直接选用首位助战",
                );
                let _ = engine
                    .wait_or_abort(scaled_ms(550), started, Some(app))
                    .await;
                return true;
            }

            // Evaluate visible 3 support rows
            for row in 0..3usize {
                let ry = 295 + (row as u32) * 260;

                // 1) Friend-only check
                if sup.friends_only {
                    let friend_roi = crop_ref_roi(&raw, &vp, 1585, ry + 18, 160, 50);
                    let green_px = friend_roi
                        .pixels()
                        .filter(|p| p[1] > 165 && p[1] > p[0] + 35)
                        .count();
                    if (green_px as f32 / (friend_roi.width() * friend_roi.height()).max(1) as f32)
                        < 0.12
                    {
                        continue;
                    }
                }

                // 2) Servant template check
                if matches!(
                    sup.recognition_mode,
                    SupportRecognitionMode::ServantOnly | SupportRecognitionMode::ServantAndCe
                ) {
                    if let Some(ref tpl) = svt_tpl {
                        let portrait_roi = crop_ref_roi(&raw, &vp, 125, ry + 8, 210, 165);
                        let (score, _, _) = match_template_ncc(&portrait_roi, tpl);
                        if score < 0.72 {
                            continue;
                        }
                    }
                }

                // 3) Craft Essence template + MLB check
                if matches!(
                    sup.recognition_mode,
                    SupportRecognitionMode::CeOnly | SupportRecognitionMode::ServantAndCe
                ) {
                    if let Some(ref tpl) = ce_tpl {
                        let ce_roi = crop_ref_roi(&raw, &vp, 125, ry + 145, 200, 78);
                        let (score, _, _) = match_template_ncc(&ce_roi, tpl);
                        if score < 0.70 {
                            continue;
                        }
                    }
                    if sup.require_mlb {
                        let mlb_roi = crop_ref_roi(&raw, &vp, 262, ry + 180, 36, 34);
                        if !detect_mlb_star(&mlb_roi) {
                            continue;
                        }
                    }
                }

                // 4) Active Skills 10/10/10 check
                let mut skills_ok = true;
                for (sk_i, &req_lv) in sup.min_skill_levels.iter().enumerate() {
                    if req_lv >= 10 {
                        let sk_roi =
                            crop_ref_roi(&raw, &vp, 1048 + (sk_i as u32) * 84, ry + 130, 38, 30);
                        if !detect_skill_level_10(&sk_roi) {
                            skills_ok = false;
                            break;
                        }
                    }
                }
                if !skills_ok {
                    continue;
                }

                // 5) CN 5-Append Skills check (5被动技能识别适配)
                let mut appends_ok = true;
                for (ap_i, &req_lv) in sup.min_append_levels.iter().enumerate() {
                    if req_lv >= 10 {
                        let ap_roi =
                            crop_ref_roi(&raw, &vp, 1326 + (ap_i as u32) * 54, ry + 130, 28, 26);
                        if !detect_skill_level_10(&ap_roi) {
                            appends_ok = false;
                            break;
                        }
                    }
                }
                if !appends_ok {
                    continue;
                }

                // Matched! Tap this support row
                let (sx, sy) = FgoCoords::support_slot_center(row);
                let _ = engine.tap_ref(adb, settings, &vp, sx, sy).await;
                engine.push_log(
                    Some(app),
                    "MATCH",
                    "Support",
                    format!(
                        "命中目标助战（当前页第 {} 栏{}），点击进入关卡",
                        row + 1,
                        if sup.require_mlb { " · 满破绿星已确认" } else { "" }
                    ),
                );
                let _ = engine
                    .wait_or_abort(scaled_ms(600), started, Some(app))
                    .await;
                return true;
            }

            // Scroll support list down if more scrolls allowed
            if scroll_try < sup.max_scrolls {
                let adj = settings.support_scroll_adjust + sup.scroll_slider_offset;
                let (x1, y1) =
                    map_ref_to_device(960, (860 + adj).clamp(600, 980), &vp, settings.screen_rotation, false);
                let (x2, y2) =
                    map_ref_to_device(960, 320, &vp, settings.screen_rotation, false);
                let _ = adb.swipe(&settings.custom_adb_path, x1, y1, x2, y2, 420).await;
                engine.push_log(
                    Some(app),
                    "INFO",
                    "Support",
                    format!("当前屏未匹配助战，下滑列表 ({}/{})", scroll_try + 1, sup.max_scrolls),
                );
                if !engine.wait_or_abort(scaled_ms(550), started, Some(app)).await {
                    return false;
                }
            }
        }

        // Refresh support list if refreshes remain
        if refresh_try < sup.max_refreshes {
            if let Ok(raw) = adb.capture_screen(&settings.custom_adb_path).await {
                let img = apply_rotation(raw, settings.screen_rotation).to_rgba8();
                let vp = detect_active_viewport(&img, settings.notch_adaptation);
                let (rx, ry) = FgoCoords::support_refresh_btn();
                let _ = engine.tap_ref(adb, settings, &vp, rx, ry).await;
                let _ = engine
                    .wait_or_abort(scaled_ms(350), started, Some(app))
                    .await;
                let (cx, cy) = FgoCoords::support_refresh_confirm();
                let _ = engine.tap_ref(adb, settings, &vp, cx, cy).await;
                engine.push_log(
                    Some(app),
                    "ACTION",
                    "Support",
                    format!(
                        "刷新助战列表 ({}/{})，等待刷新冷却...",
                        refresh_try + 1,
                        sup.max_refreshes
                    ),
                );
                if !engine
                    .wait_or_abort(scaled_ms(3200), started, Some(app))
                    .await
                {
                    return false;
                }
            }
        }
    }

    false
}
