pub mod adb;
pub mod catalog;
pub mod data;
pub mod engine;
pub mod models;
pub mod ocr;
pub mod storage;
pub mod vision;

use std::io::Cursor;
use std::sync::Arc;

use base64::Engine;
use chrono::Local;
use image::{DynamicImage, ImageFormat};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::adb::AdbController;
use crate::data::{builtin_material_drops, builtin_mystic_codes};
use crate::engine::{AutomationEngine, EngineEventSink};
use crate::models::{
    AdbDiscoveryStatus, AppSettings, BattlePreset, CalibrationOverlay, CapturePreview,
    CatalogSyncReport, CraftEssenceRecord, EngineLogEntry, EngineStatusSnapshot, FpCeConfig,
    GameScreenKind, LotteryConfig, MaterialDropRecord, MysticCodeRecord, ServantRecord,
    ServerRegion, TemplateCategory, TemplateMeta, TurnCheckpoint,
};
use crate::ocr::{MacVisionOcr, OcrEngine};
use crate::storage::AppStorage;
use crate::vision::{
    analyze_command_cards, analyze_np_bars, apply_rotation, build_calibration_overlay,
    classify_screen_with_ocr, crop_ref_roi, detect_active_viewport, map_ref_to_device,
};

struct TauriEventSink(AppHandle);

impl EngineEventSink for TauriEventSink {
    fn emit_status(&self, snapshot: &EngineStatusSnapshot) {
        let _ = self.0.emit("engine://status", snapshot);
    }

    fn emit_log(&self, entry: &EngineLogEntry) {
        let _ = self.0.emit("engine://log", entry);
    }

    fn emit_checkpoint(&self, checkpoint: &TurnCheckpoint) {
        let _ = self.0.emit("engine://checkpoint", checkpoint);
    }
}

pub struct AppState {
    pub adb: Arc<AdbController>,
    pub ocr: Arc<dyn OcrEngine>,
    pub engine: Arc<AutomationEngine>,
    pub storage: AppStorage,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameDataBundle {
    pub servants: Vec<ServantRecord>,
    pub craft_essences: Vec<CraftEssenceRecord>,
    pub mystic_codes: Vec<MysticCodeRecord>,
    pub material_drops: Vec<MaterialDropRecord>,
}

#[tauri::command]
async fn discover_adb_devices(state: State<'_, AppState>) -> Result<AdbDiscoveryStatus, String> {
    let settings = state.storage.load_settings();
    Ok(state.adb.discover_devices(&settings.custom_adb_path).await)
}

#[tauri::command]
async fn connect_adb_device(
    mut address: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    address = address.trim().to_string();
    let mut settings = state.storage.load_settings();
    let msg = state
        .adb
        .connect_endpoint(&settings.custom_adb_path, &address)
        .await?;
    settings.last_adb_address = address.clone();
    let _ = state.storage.save_settings(&settings);
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "ADB",
        format!("连接设备成功: {} ({})", address, msg),
    );
    Ok(msg)
}

#[tauri::command]
async fn disconnect_adb_device(
    address: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let settings = state.storage.load_settings();
    let msg = state
        .adb
        .disconnect_endpoint(&settings.custom_adb_path, &address)
        .await?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "ADB",
        format!("已断开设备: {}", address),
    );
    Ok(msg)
}

#[tauri::command]
fn select_adb_device(serial: Option<String>, state: State<'_, AppState>, app: AppHandle) {
    state.adb.set_active_serial(serial.clone());
    if let Some(s) = serial {
        state.engine.push_log(
            Some(&TauriEventSink(app)),
            "INFO",
            "ADB",
            format!("切换当前控制目标设备 → {}", s),
        );
    }
}

#[tauri::command]
async fn capture_live_preview(state: State<'_, AppState>) -> Result<CapturePreview, String> {
    let settings = state.storage.load_settings();
    let raw_dyn = state.adb.capture_screen(&settings.custom_adb_path).await?;
    let rotated = apply_rotation(raw_dyn, settings.screen_rotation);
    let rgba = rotated.to_rgba8();

    let viewport = detect_active_viewport(&rgba, settings.notch_adaptation);
    let (detected_screen, detected_wave) =
        classify_screen_with_ocr(&rgba, &viewport, Some(state.ocr.as_ref()));
    let np_bars = analyze_np_bars(&rgba, &viewport);
    let detected_cards = analyze_command_cards(&rgba, &viewport);

    // Encode preview PNG (downscaled to max 1280w if huge, keeping UI ultra-responsive)
    let preview_dyn = if rgba.width() > 1280 {
        let h = ((1280.0 / rgba.width() as f32) * rgba.height() as f32).round() as u32;
        DynamicImage::ImageRgba8(rgba).thumbnail(1280, h.max(1))
    } else {
        DynamicImage::ImageRgba8(rgba)
    };

    let mut png_bytes = Vec::new();
    preview_dyn
        .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
        .map_err(|e| format!("编码预览图失败: {}", e))?;

    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
    Ok(CapturePreview {
        base64_png: format!("data:image/png;base64,{}", b64),
        viewport,
        detected_screen,
        detected_wave,
        np_bars,
        detected_cards,
        timestamp: Local::now().format("%H:%M:%S").to_string(),
    })
}

#[tauri::command]
fn get_calibration_overlay(screen: GameScreenKind) -> CalibrationOverlay {
    build_calibration_overlay(screen)
}

#[tauri::command]
fn analyze_local_screenshot(
    image_base64: String,
    state: State<'_, AppState>,
) -> Result<CapturePreview, String> {
    let settings = state.storage.load_settings();
    let raw_b64 = image_base64
        .split(',')
        .next_back()
        .unwrap_or(&image_base64)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("解码本地截图 Base64 失败: {}", e))?;
    let raw_dyn = image::load_from_memory(&bytes)
        .map_err(|e| format!("解析本地截图失败: {}", e))?;
    let rotated = apply_rotation(raw_dyn, settings.screen_rotation);
    let rgba = rotated.to_rgba8();

    let viewport = detect_active_viewport(&rgba, settings.notch_adaptation);
    let (detected_screen, detected_wave) =
        classify_screen_with_ocr(&rgba, &viewport, Some(state.ocr.as_ref()));
    let np_bars = analyze_np_bars(&rgba, &viewport);
    let detected_cards = analyze_command_cards(&rgba, &viewport);

    let preview_dyn = if rgba.width() > 1280 {
        let h = ((1280.0 / rgba.width() as f32) * rgba.height() as f32).round() as u32;
        DynamicImage::ImageRgba8(rgba).thumbnail(1280, h.max(1))
    } else {
        DynamicImage::ImageRgba8(rgba)
    };
    let mut png_bytes = Vec::new();
    preview_dyn
        .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
        .map_err(|e| format!("编码本地预览图失败: {}", e))?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);

    Ok(CapturePreview {
        base64_png: format!("data:image/png;base64,{}", b64),
        viewport,
        detected_screen,
        detected_wave,
        np_bars,
        detected_cards,
        timestamp: Local::now().format("%H:%M:%S").to_string(),
    })
}

#[tauri::command]
async fn send_test_tap(
    ref_x: i32,
    ref_y: i32,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    let settings = state.storage.load_settings();
    let raw_dyn = state.adb.capture_screen(&settings.custom_adb_path).await?;
    let rgba = apply_rotation(raw_dyn, settings.screen_rotation).to_rgba8();
    let vp = detect_active_viewport(&rgba, settings.notch_adaptation);
    let (dx, dy) = map_ref_to_device(ref_x, ref_y, &vp, settings.screen_rotation, false);
    state.adb.tap(&settings.custom_adb_path, dx, dy).await?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "ACTION",
        "TestTap",
        format!("测试点击：标准坐标 ({}, {}) → 设备像素 ({}, {})", ref_x, ref_y, dx, dy),
    );
    Ok(())
}

#[tauri::command]
fn list_templates(state: State<'_, AppState>) -> Vec<TemplateMeta> {
    state.storage.load_templates()
}

#[tauri::command]
async fn crop_template_from_screen(
    name: String,
    category: TemplateCategory,
    class_name: Option<String>,
    rx: u32,
    ry: u32,
    rw: u32,
    rh: u32,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<TemplateMeta, String> {
    if name.trim().is_empty() {
        return Err("请输入模板名称（例如：满破活动礼装 / C呆头像）".to_string());
    }
    let settings = state.storage.load_settings();
    let raw_dyn = state.adb.capture_screen(&settings.custom_adb_path).await?;
    let rgba = apply_rotation(raw_dyn, settings.screen_rotation).to_rgba8();
    let vp = detect_active_viewport(&rgba, settings.notch_adaptation);
    let cropped = crop_ref_roi(&rgba, &vp, rx, ry, rw.max(12), rh.max(12));
    let meta = state
        .storage
        .save_template_rgba(&name, category, class_name, &cropped)?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "Template",
        format!("已截取并保存识图模板「{}」({}x{})", meta.name, meta.width, meta.height),
    );
    Ok(meta)
}

#[tauri::command]
fn upload_template_base64(
    name: String,
    category: TemplateCategory,
    class_name: Option<String>,
    png_base64: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<TemplateMeta, String> {
    let raw_b64 = png_base64
        .split(',')
        .next_back()
        .unwrap_or(&png_base64)
        .trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(raw_b64)
        .map_err(|e| format!("解码模板图片 Base64 失败: {}", e))?;
    let img = image::load_from_memory(&bytes)
        .map_err(|e| format!("解析模板图片失败: {}", e))?
        .to_rgba8();
    let meta = state
        .storage
        .save_template_rgba(&name, category, class_name, &img)?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "Template",
        format!("成功导入外部识图模板「{}」", meta.name),
    );
    Ok(meta)
}

#[tauri::command]
fn delete_template(id: String, state: State<'_, AppState>) -> Result<Vec<TemplateMeta>, String> {
    state.storage.delete_template(&id)
}

#[tauri::command]
fn get_static_gamedata(
    region: Option<ServerRegion>,
    state: State<'_, AppState>,
) -> GameDataBundle {
    let eff_region = region.unwrap_or_else(|| state.storage.load_settings().server_region);
    GameDataBundle {
        servants: state.storage.load_all_servants_for_region(eff_region),
        craft_essences: state.storage.load_region_craft_essences(eff_region),
        mystic_codes: builtin_mystic_codes(),
        material_drops: builtin_material_drops(),
    }
}

#[tauri::command]
async fn sync_atlas_catalog(
    region: ServerRegion,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<CatalogSyncReport, String> {
    let settings = state.storage.load_settings();
    let sink = TauriEventSink(app);
    state.engine.push_log(
        Some(&sink),
        "INFO",
        "Catalog",
        format!("开始同步 Atlas Academy {:?} 全量从者与概念礼装图鉴...", region),
    );
    let report =
        crate::catalog::sync_region_catalog(&state.storage, region, &settings.http_proxy).await?;
    state.engine.push_log(
        Some(&sink),
        "INFO",
        "Catalog",
        format!(
            "同步完成 ({:?})：{} 骑从者，{} 张概念礼装",
            report.region, report.servants_total, report.craft_essences_total
        ),
    );
    Ok(report)
}

#[tauri::command]
fn merge_synced_servants(
    servants: Vec<ServantRecord>,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<usize, String> {
    let added = state.storage.merge_extra_servants(servants)?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "Database",
        format!("从者图鉴同步完成：新增 {} 名从者数据", added),
    );
    Ok(added)
}

#[tauri::command]
fn list_presets(state: State<'_, AppState>) -> Vec<BattlePreset> {
    state.storage.load_presets()
}

#[tauri::command]
fn save_preset(preset: BattlePreset, state: State<'_, AppState>, app: AppHandle) -> Result<Vec<BattlePreset>, String> {
    let name = preset.name.clone();
    let list = state.storage.upsert_preset(preset)?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "Preset",
        format!("已保存刷本队伍预设「{}」", name),
    );
    Ok(list)
}

#[tauri::command]
fn delete_preset(id: String, state: State<'_, AppState>) -> Result<Vec<BattlePreset>, String> {
    state.storage.delete_preset(&id)
}

#[tauri::command]
fn get_settings(state: State<'_, AppState>) -> AppSettings {
    state.storage.load_settings()
}

#[tauri::command]
fn update_settings(
    settings: AppSettings,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<AppSettings, String> {
    state.storage.save_settings(&settings)?;
    state.engine.push_log(
        Some(&TauriEventSink(app)),
        "INFO",
        "Settings",
        "全局运行参数已更新保存",
    );
    Ok(settings)
}

#[tauri::command]
fn export_patch_bundle(state: State<'_, AppState>) -> Result<String, String> {
    state.storage.export_bundle_zip_base64()
}

#[tauri::command]
fn import_patch_bundle(
    zip_base64: String,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<String, String> {
    let clean = zip_base64.split(',').next_back().unwrap_or(&zip_base64).trim();
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(clean)
        .map_err(|e| format!("解析补丁包 Base64 失败: {}", e))?;
    let summary = state.storage.import_bundle_zip_bytes(&bytes)?;
    state
        .engine
        .push_log(Some(&TauriEventSink(app)), "INFO", "Patch", &summary);
    Ok(summary)
}

#[tauri::command]
fn get_engine_status(state: State<'_, AppState>) -> EngineStatusSnapshot {
    state.engine.get_status()
}

#[tauri::command]
fn get_engine_logs(state: State<'_, AppState>) -> Vec<EngineLogEntry> {
    state.engine.get_logs()
}

#[tauri::command]
fn clear_engine_logs(state: State<'_, AppState>) {
    state.engine.clear_logs();
}

#[tauri::command]
fn start_battle_farming(
    preset: BattlePreset,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    AutomationEngine::spawn_battle_farming(
        Arc::clone(&state.engine),
        Arc::clone(&state.adb),
        Arc::clone(&state.ocr),
        state.storage.clone(),
        preset,
        Arc::new(TauriEventSink(app)),
    )
}

#[tauri::command]
fn start_lottery_task(
    config: LotteryConfig,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    AutomationEngine::spawn_lottery(
        Arc::clone(&state.engine),
        Arc::clone(&state.adb),
        Arc::clone(&state.ocr),
        state.storage.clone(),
        config,
        Arc::new(TauriEventSink(app)),
    )
}

#[tauri::command]
fn start_fp_ce_task(
    config: FpCeConfig,
    state: State<'_, AppState>,
    app: AppHandle,
) -> Result<(), String> {
    AutomationEngine::spawn_fp_or_ce_bomb(
        Arc::clone(&state.engine),
        Arc::clone(&state.adb),
        state.storage.clone(),
        config,
        Arc::new(TauriEventSink(app)),
    )
}

#[tauri::command]
fn toggle_pause_task(state: State<'_, AppState>, app: AppHandle) -> bool {
    state.engine.toggle_pause(Some(&TauriEventSink(app)))
}

#[tauri::command]
fn stop_active_task(state: State<'_, AppState>, app: AppHandle) {
    state.engine.request_stop(Some(&TauriEventSink(app)));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let identifier = app.config().identifier.clone();
            let app_state = AppState {
                adb: Arc::new(AdbController::default()),
                ocr: Arc::new(MacVisionOcr::new()),
                engine: Arc::new(AutomationEngine::default()),
                storage: AppStorage::new_for_identifier(&identifier),
            };
            app.manage(app_state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            discover_adb_devices,
            connect_adb_device,
            disconnect_adb_device,
            select_adb_device,
            capture_live_preview,
            get_calibration_overlay,
            analyze_local_screenshot,
            send_test_tap,
            list_templates,
            crop_template_from_screen,
            upload_template_base64,
            delete_template,
            get_static_gamedata,
            sync_atlas_catalog,
            merge_synced_servants,
            list_presets,
            save_preset,
            delete_preset,
            get_settings,
            update_settings,
            export_patch_bundle,
            import_patch_bundle,
            get_engine_status,
            get_engine_logs,
            clear_engine_logs,
            start_battle_farming,
            start_lottery_task,
            start_fp_ce_task,
            toggle_pause_task,
            stop_active_task,
        ])
        .run(tauri::generate_context!())
        .expect("error while running PaperMoon");
}
