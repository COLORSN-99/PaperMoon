use std::path::PathBuf;
use std::sync::Mutex;

use image::{DynamicImage, Rgba, RgbaImage};
use tokio::process::Command;

use crate::models::{AdbDeviceInfo, AdbDiscoveryStatus, GameScreenKind, ServerRegion};
use crate::vision::fill_rect;

pub const MOCK_SERIAL: &str = "mock://fgo-sim";

#[derive(Debug, Clone)]
pub struct MockSimulatorState {
    pub enabled: bool,
    pub screen: GameScreenKind,
    pub wave: u8,
    pub np_gauges: [u8; 3],
    pub ap_remaining: i32,
    pub support_scroll_index: u8,
    pub lottery_items_left: u32,
}

impl Default for MockSimulatorState {
    fn default() -> Self {
        Self {
            enabled: true,
            screen: GameScreenKind::SupportSelect,
            wave: 1,
            np_gauges: [100, 80, 100],
            ap_remaining: 80,
            support_scroll_index: 0,
            lottery_items_left: 300,
        }
    }
}

pub struct AdbController {
    pub active_serial: Mutex<Option<String>>,
    pub mock_state: Mutex<MockSimulatorState>,
}

impl Default for AdbController {
    fn default() -> Self {
        Self {
            active_serial: Mutex::new(Some(MOCK_SERIAL.to_string())),
            mock_state: Mutex::new(MockSimulatorState::default()),
        }
    }
}

impl AdbController {
    pub fn candidate_adb_paths(custom_path: &str) -> Vec<String> {
        let mut candidates = Vec::new();
        if !custom_path.trim().is_empty() {
            candidates.push(custom_path.trim().to_string());
        }
        candidates.push("/opt/homebrew/bin/adb".to_string());
        candidates.push("/usr/local/bin/adb".to_string());
        if let Some(home) = dirs::home_dir() {
            candidates.push(
                home.join("Library/Android/sdk/platform-tools/adb")
                    .to_string_lossy()
                    .to_string(),
            );
        }
        // MuMu Player Pro for macOS common bundle locations
        candidates.push(
            "/Applications/MuMuPlayer.app/Contents/MacOS/MuMuEmulator.app/Contents/MacOS/tools/adb"
                .to_string(),
        );
        candidates.push(
            "/Applications/MuMuPlayerPro.app/Contents/MacOS/MuMuEmulator.app/Contents/MacOS/tools/adb"
                .to_string(),
        );
        candidates.push(
            "/Applications/MuMuPlayer.app/Contents/Resources/tools/adb".to_string(),
        );
        candidates.push("/Applications/BlueStacks.app/Contents/MacOS/hd-adb".to_string());
        candidates
    }

    pub async fn resolve_adb_binary(&self, custom_path: &str) -> Option<String> {
        for path in Self::candidate_adb_paths(custom_path) {
            if PathBuf::from(&path).is_file() {
                return Some(path);
            }
        }
        // Fallback to PATH lookup
        if let Ok(output) = Command::new("which").arg("adb").output().await {
            if output.status.success() {
                let found = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !found.is_empty() {
                    return Some(found);
                }
            }
        }
        None
    }

    pub async fn discover_devices(&self, custom_adb_path: &str) -> AdbDiscoveryStatus {
        let candidate_paths = Self::candidate_adb_paths(custom_adb_path);
        let resolved_adb_path = self.resolve_adb_binary(custom_adb_path).await;
        let mut devices = Vec::new();

        if let Some(ref adb_bin) = resolved_adb_path {
            if let Ok(output) = Command::new(adb_bin).args(["devices", "-l"]).output().await {
                let stdout = String::from_utf8_lossy(&output.stdout);
                for line in stdout.lines().skip(1) {
                    let trimmed = line.trim();
                    if trimmed.is_empty() || trimmed.starts_with('*') {
                        continue;
                    }
                    let parts: Vec<&str> = trimmed.split_whitespace().collect();
                    if parts.len() >= 2 {
                        let serial = parts[0].to_string();
                        let state = parts[1].to_string();
                        let model = parts
                            .iter()
                            .find_map(|p| p.strip_prefix("model:"))
                            .unwrap_or("Android / MuMu")
                            .to_string();

                        let (resolution, fg_app) = if state == "device" {
                            let res = self
                                .query_device_resolution(adb_bin, &serial)
                                .await
                                .unwrap_or_else(|| "1920x1080".to_string());
                            let fg = self
                                .query_foreground_package(adb_bin, &serial)
                                .await
                                .unwrap_or_else(|| "未知进程".to_string());
                            (res, fg)
                        } else {
                            ("-".to_string(), "-".to_string())
                        };

                        devices.push(AdbDeviceInfo {
                            serial,
                            state,
                            model,
                            is_mock: false,
                            resolution,
                            foreground_app: fg_app,
                        });
                    }
                }
            }
        }

        // Always append built-in interactive sandbox device if enabled
        let mock_enabled = self.mock_state.lock().unwrap().enabled;
        if mock_enabled {
            devices.push(AdbDeviceInfo {
                serial: MOCK_SERIAL.to_string(),
                state: "device".to_string(),
                model: "PaperMoon 内置 FGO 沙盒演练设备".to_string(),
                is_mock: true,
                resolution: "1920x1080".to_string(),
                foreground_app: "com.bilibili.fatego (模拟环境)".to_string(),
            });
        }

        let mut active_guard = self.active_serial.lock().unwrap();
        if let Some(ref current) = *active_guard {
            if !devices.iter().any(|d| &d.serial == current && d.state == "device") {
                *active_guard = devices
                    .iter()
                    .find(|d| d.state == "device")
                    .map(|d| d.serial.clone());
            }
        } else {
            *active_guard = devices
                .iter()
                .find(|d| !d.is_mock && d.state == "device")
                .or_else(|| devices.iter().find(|d| d.state == "device"))
                .map(|d| d.serial.clone());
        }

        AdbDiscoveryStatus {
            adb_available: resolved_adb_path.is_some(),
            resolved_adb_path,
            candidate_paths,
            devices,
            active_serial: active_guard.clone(),
        }
    }

    pub async fn connect_endpoint(
        &self,
        custom_adb_path: &str,
        address: &str,
    ) -> Result<String, String> {
        if address.trim() == MOCK_SERIAL {
            self.mock_state.lock().unwrap().enabled = true;
            *self.active_serial.lock().unwrap() = Some(MOCK_SERIAL.to_string());
            return Ok("已切换至内置 FGO 沙盒演练设备".to_string());
        }

        let adb_bin = self.resolve_adb_binary(custom_adb_path).await.ok_or_else(|| {
            "未检测到本机 ADB 程序。请安装 MuMu模拟器Pro，或执行 `brew install --cask android-platform-tools`，或在系统设置中指定 adb 路径。".to_string()
        })?;

        let addr = address.trim();
        let output = Command::new(&adb_bin)
            .args(["connect", addr])
            .output()
            .await
            .map_err(|e| format!("执行 adb connect 失败: {}", e))?;

        let msg = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
        .trim()
        .to_string();

        if msg.contains("connected to") || msg.contains("already connected") {
            *self.active_serial.lock().unwrap() = Some(addr.to_string());
            Ok(msg)
        } else {
            Err(if msg.is_empty() {
                format!("无法连接至 {}", addr)
            } else {
                msg
            })
        }
    }

    pub async fn disconnect_endpoint(
        &self,
        custom_adb_path: &str,
        address: &str,
    ) -> Result<String, String> {
        if address.trim() == MOCK_SERIAL {
            let mut active = self.active_serial.lock().unwrap();
            if active.as_deref() == Some(MOCK_SERIAL) {
                *active = None;
            }
            return Ok("已断开沙盒设备".to_string());
        }
        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未找到 ADB 可执行文件".to_string())?;
        let output = Command::new(&adb_bin)
            .args(["disconnect", address.trim()])
            .output()
            .await
            .map_err(|e| format!("断开失败: {}", e))?;
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    pub fn set_active_serial(&self, serial: Option<String>) {
        *self.active_serial.lock().unwrap() = serial;
    }

    pub fn get_active_serial(&self) -> Option<String> {
        self.active_serial.lock().unwrap().clone()
    }

    pub fn set_mock_scene(&self, screen: GameScreenKind, wave: u8) {
        let mut st = self.mock_state.lock().unwrap();
        st.enabled = true;
        st.screen = screen;
        st.wave = wave.clamp(1, 3);
    }

    /// Capture raw screenshot directly into memory (`adb exec-out screencap -p`).
    pub async fn capture_screen(&self, custom_adb_path: &str) -> Result<DynamicImage, String> {
        let serial = self
            .get_active_serial()
            .ok_or_else(|| "当前未选择任何已连接的 ADB 设备".to_string())?;

        if serial == MOCK_SERIAL {
            let state = self.mock_state.lock().unwrap().clone();
            return Ok(DynamicImage::ImageRgba8(render_mock_fgo_frame(&state)));
        }

        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未检测到 ADB 可执行文件".to_string())?;

        let output = Command::new(&adb_bin)
            .args(["-s", &serial, "exec-out", "screencap", "-p"])
            .output()
            .await
            .map_err(|e| format!("ADB 截屏进程启动失败: {}", e))?;

        if !output.status.success() || output.stdout.is_empty() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("ADB 抓屏返回异常: {}", err.trim()));
        }

        image::load_from_memory(&output.stdout)
            .map_err(|e| format!("解析模拟器 PNG 画面数据失败: {}", e))
    }

    /// Pure background touch tap via ADB (`input tap x y`), never moving macOS cursor.
    pub async fn tap(&self, custom_adb_path: &str, x: i32, y: i32) -> Result<(), String> {
        let serial = self
            .get_active_serial()
            .ok_or_else(|| "未选择 ADB 设备".to_string())?;

        if serial == MOCK_SERIAL {
            let mut st = self.mock_state.lock().unwrap();
            advance_mock_on_tap(&mut st, x, y);
            return Ok(());
        }

        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未找到 ADB".to_string())?;

        let status = Command::new(&adb_bin)
            .args([
                "-s",
                &serial,
                "shell",
                "input",
                "tap",
                &x.to_string(),
                &y.to_string(),
            ])
            .status()
            .await
            .map_err(|e| format!("ADB tap 失败: {}", e))?;

        if status.success() {
            Ok(())
        } else {
            Err("ADB tap 返回非零状态".to_string())
        }
    }

    /// Pure background swipe via ADB (`input swipe x1 y1 x2 y2 duration_ms`).
    pub async fn swipe(
        &self,
        custom_adb_path: &str,
        x1: i32,
        y1: i32,
        x2: i32,
        y2: i32,
        duration_ms: u32,
    ) -> Result<(), String> {
        let serial = self
            .get_active_serial()
            .ok_or_else(|| "未选择 ADB 设备".to_string())?;

        if serial == MOCK_SERIAL {
            let mut st = self.mock_state.lock().unwrap();
            if st.screen == GameScreenKind::SupportSelect && y2 < y1 {
                st.support_scroll_index = st.support_scroll_index.saturating_add(1).min(4);
            }
            return Ok(());
        }

        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未找到 ADB".to_string())?;

        let status = Command::new(&adb_bin)
            .args([
                "-s",
                &serial,
                "shell",
                "input",
                "swipe",
                &x1.to_string(),
                &y1.to_string(),
                &x2.to_string(),
                &y2.to_string(),
                &duration_ms.to_string(),
            ])
            .status()
            .await
            .map_err(|e| format!("ADB swipe 失败: {}", e))?;

        if status.success() {
            Ok(())
        } else {
            Err("ADB swipe 返回非零状态".to_string())
        }
    }

    /// Ensure FGO package is alive, and relaunch if crashed (`闪退自动重启`).
    pub async fn check_or_relaunch_fgo(
        &self,
        custom_adb_path: &str,
        region: ServerRegion,
        relaunch: bool,
    ) -> Result<bool, String> {
        let serial = self
            .get_active_serial()
            .ok_or_else(|| "未连接设备".to_string())?;
        if serial == MOCK_SERIAL {
            return Ok(true);
        }

        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未找到 ADB".to_string())?;

        let pkg = match region {
            ServerRegion::CN => "com.bilibili.fatego",
            ServerRegion::JP => "com.aniplex.fategrandorder",
            ServerRegion::TW => "tw.com.komoe.fgomycard",
        };

        let pid_out = Command::new(&adb_bin)
            .args(["-s", &serial, "shell", "pidof", pkg])
            .output()
            .await
            .map_err(|e| e.to_string())?;

        let alive = !String::from_utf8_lossy(&pid_out.stdout).trim().is_empty();
        if !alive && relaunch {
            let _ = Command::new(&adb_bin)
                .args([
                    "-s",
                    &serial,
                    "shell",
                    "monkey",
                    "-p",
                    pkg,
                    "-c",
                    "android.intent.category.LAUNCHER",
                    "1",
                ])
                .output()
                .await;
        }
        Ok(alive)
    }

    async fn query_device_resolution(&self, adb_bin: &str, serial: &str) -> Option<String> {
        let out = Command::new(adb_bin)
            .args(["-s", serial, "shell", "wm", "size"])
            .output()
            .await
            .ok()?;
        let s = String::from_utf8_lossy(&out.stdout);
        s.lines()
            .find_map(|l| l.split(':').nth(1))
            .map(|v| v.trim().to_string())
    }

    async fn query_foreground_package(&self, adb_bin: &str, serial: &str) -> Option<String> {
        let out = Command::new(adb_bin)
            .args(["-s", serial, "shell", "pidof", "com.bilibili.fatego"])
            .output()
            .await
            .ok()?;
        if !String::from_utf8_lossy(&out.stdout).trim().is_empty() {
            return Some("FGO 国服 (com.bilibili.fatego)".to_string());
        }
        let jp = Command::new(adb_bin)
            .args(["-s", serial, "shell", "pidof", "com.aniplex.fategrandorder"])
            .output()
            .await
            .ok()?;
        if !String::from_utf8_lossy(&jp.stdout).trim().is_empty() {
            return Some("FGO 日服 (com.aniplex.fategrandorder)".to_string());
        }
        Some("桌面 / 待启动 FGO".to_string())
    }
}

/// Interactive state machine transition for the built-in FGO sandbox simulator.
fn advance_mock_on_tap(st: &mut MockSimulatorState, x: i32, y: i32) {
    match st.screen {
        GameScreenKind::SupportSelect => {
            if (1200..=1340).contains(&x) && (150..=235).contains(&y) {
                st.support_scroll_index = 0;
            } else if y >= 300 && y <= 1010 {
                st.screen = GameScreenKind::PartyConfirm;
            }
        }
        GameScreenKind::PartyConfirm => {
            if x >= 1580 && y >= 930 {
                st.wave = 1;
                st.np_gauges = [100, 100, 100];
                st.screen = GameScreenKind::BattleReady;
            }
        }
        GameScreenKind::BattleReady => {
            // Skill taps boost NP gauge to 100%
            if y >= 800 && y <= 920 && x < 1520 {
                st.np_gauges = [100, 100, 100];
            }
            // Attack button at (1705, 905)
            if (1590..=1830).contains(&x) && (815..=995).contains(&y) {
                st.screen = GameScreenKind::BattleCardSelect;
            }
        }
        GameScreenKind::BattleCardSelect => {
            // Tapping command card area advances wave or finishes battle
            if (620..=920).contains(&y) {
                if st.wave < 3 {
                    st.wave += 1;
                    st.np_gauges = [100, 100, 100];
                    st.screen = GameScreenKind::BattleReady;
                } else {
                    st.screen = GameScreenKind::BattleResultBond;
                }
            }
        }
        GameScreenKind::BattleResultBond => {
            st.screen = GameScreenKind::BattleResultDrops;
        }
        GameScreenKind::BattleResultDrops => {
            st.screen = GameScreenKind::RepeatQuestPopup;
        }
        GameScreenKind::RepeatQuestPopup => {
            if x >= 1050 && y >= 760 {
                st.ap_remaining -= 40;
                if st.ap_remaining < 40 {
                    st.screen = GameScreenKind::ApRefillPopup;
                } else {
                    st.support_scroll_index = 0;
                    st.screen = GameScreenKind::SupportSelect;
                }
            } else {
                st.screen = GameScreenKind::MainMenu;
            }
        }
        GameScreenKind::ApRefillPopup => {
            if y >= 300 && y <= 900 {
                st.ap_remaining = 140;
                st.support_scroll_index = 0;
                st.screen = GameScreenKind::SupportSelect;
            }
        }
        GameScreenKind::LotteryScreen => {
            if (450..=820).contains(&x) && (560..=760).contains(&y) {
                st.lottery_items_left = st.lottery_items_left.saturating_sub(100);
            } else if x >= 1520 && (290..=440).contains(&y) {
                st.lottery_items_left = 300;
            }
        }
        GameScreenKind::FpGachaScreen | GameScreenKind::CeEnhanceScreen | GameScreenKind::MainMenu => {
            if st.screen == GameScreenKind::MainMenu {
                st.screen = GameScreenKind::SupportSelect;
            }
        }
        _ => {
            st.screen = GameScreenKind::BattleReady;
        }
    }
}

/// Render a clean, structured 1920x1080 synthetic FGO screen for preview, CV verification, and cropping.
pub fn render_mock_fgo_frame(st: &MockSimulatorState) -> RgbaImage {
    let mut img = RgbaImage::from_pixel(1920, 1080, Rgba([18, 22, 38, 255]));

    let tag_code: u8 = match st.screen {
        GameScreenKind::MainMenu => 1,
        GameScreenKind::SupportSelect => 2,
        GameScreenKind::PartyConfirm => 3,
        GameScreenKind::ApRefillPopup => 4,
        GameScreenKind::BattleReady => 5,
        GameScreenKind::BattleCardSelect => 6,
        GameScreenKind::BattleAnimating => 7,
        GameScreenKind::BattleResultBond => 8,
        GameScreenKind::BattleResultDrops => 9,
        GameScreenKind::RepeatQuestPopup => 10,
        GameScreenKind::NetworkRetryPopup => 11,
        GameScreenKind::LotteryScreen => 12,
        GameScreenKind::PresentBoxFullPopup => 13,
        GameScreenKind::FpGachaScreen => 14,
        GameScreenKind::CeEnhanceScreen => 15,
        GameScreenKind::Unknown => 0,
    };

    match st.screen {
        GameScreenKind::SupportSelect => {
            // Top FGO blue header + class tab bar
            fill_rect(&mut img, 0, 0, 1920, 130, [24, 52, 108, 255]);
            fill_rect(&mut img, 80, 155, 1320, 74, [32, 42, 74, 255]);
            for i in 0..10 {
                let cx = 112 + i * 74;
                let col = if i == 5 {
                    [235, 195, 65, 255] // Caster highlighted gold
                } else {
                    [65, 120, 210, 255]
                };
                fill_rect(&mut img, cx, 165, 56, 54, col);
            }
            // Refresh button
            fill_rect(&mut img, 1205, 165, 120, 54, [62, 156, 232, 255]);

            // 3 Support rows with portraits, CE boxes, MLB green star on row 0 & 1, 10/10/10 badges
            for row in 0..3u32 {
                let ry = 295 + row * 260;
                fill_rect(&mut img, 110, ry, 1660, 225, [232, 236, 246, 255]);
                // Servant portrait frame
                let portrait_col = match row {
                    0 => [92, 148, 238, 255],  // Castoria blue-gold
                    1 => [225, 88, 138, 255],  // Koyanskaya pink
                    _ => [118, 92, 195, 255],  // Oberon indigo
                };
                fill_rect(&mut img, 145, ry + 22, 150, 132, portrait_col);
                fill_rect(&mut img, 168, ry + 42, 104, 86, [248, 226, 152, 255]);

                // Craft Essence icon below/beside portrait (145, ry+158, 150x52)
                let ce_col = if row == 1 {
                    [218, 155, 52, 255] // Lunchtime / Event CE
                } else {
                    [78, 168, 212, 255]
                };
                fill_rect(&mut img, 145, ry + 158, 150, 52, ce_col);
                // MLB green star at bottom-right of CE on row 0 & 1
                if row <= 1 {
                    fill_rect(&mut img, 272, ry + 188, 20, 20, [92, 242, 118, 255]);
                }

                // Active skills 1/2/3 level 10 gold badges
                for sk in 0..3u32 {
                    fill_rect(&mut img, 1020 + sk * 84, ry + 95, 66, 66, [55, 72, 110, 255]);
                    fill_rect(&mut img, 1056 + sk * 84, ry + 136, 28, 22, [246, 208, 76, 255]);
                }
                // 5 Append skills row (CN 5被动适配)
                for ap in 0..5u32 {
                    fill_rect(&mut img, 1310 + ap * 54, ry + 108, 44, 48, [48, 60, 88, 255]);
                    if ap == 1 {
                        fill_rect(&mut img, 1332 + ap * 54, ry + 136, 20, 18, [246, 208, 76, 255]);
                    }
                }
                // Friend badge green strip
                fill_rect(&mut img, 1595, ry + 24, 145, 40, [74, 198, 108, 255]);
            }
        }
        GameScreenKind::PartyConfirm => {
            fill_rect(&mut img, 0, 0, 1920, 110, [22, 44, 92, 255]);
            for slot in 0..6u32 {
                let sx = 85 + slot * 292;
                fill_rect(&mut img, sx, 210, 260, 580, [42, 54, 88, 255]);
                fill_rect(&mut img, sx + 20, 240, 220, 360, [95, 130, 205, 255]);
            }
            // Start Quest blue-gold button at (1755, 1005)
            fill_rect(&mut img, 1590, 945, 295, 110, [46, 138, 238, 255]);
        }
        GameScreenKind::BattleReady => {
            // Sky/stage backdrop
            fill_rect(&mut img, 0, 0, 1920, 680, [34, 30, 62, 255]);
            // Enemy target panels top-left
            for e in 0..3u32 {
                fill_rect(&mut img, 75 + e * 365, 52, 290, 82, [58, 36, 56, 255]);
                fill_rect(&mut img, 95 + e * 365, 105, 240, 14, [232, 74, 74, 255]);
            }
            // Wave counter box + speed toggle
            fill_rect(&mut img, 1265, 18, 165, 58, [25, 32, 54, 255]);
            fill_rect(&mut img, 1705, 52, 125, 62, [48, 98, 185, 255]);
            // Command Spell & Master Mystic Code button
            fill_rect(&mut img, 1745, 175, 115, 105, [195, 48, 68, 255]);
            fill_rect(&mut img, 1735, 422, 118, 100, [58, 116, 210, 255]);

            // 3 Frontline Servants + 9 Skill Icons + NP Bars
            for s in 0..3u32 {
                let base_x = 58 + s * 476;
                fill_rect(&mut img, base_x, 795, 435, 250, [26, 36, 62, 255]);
                for sk in 0..3u32 {
                    let sx = base_x + 18 + sk * 134;
                    let sk_col = match sk {
                        0 => [218, 78, 78, 255],
                        1 => [68, 145, 228, 255],
                        _ => [228, 182, 56, 255],
                    };
                    fill_rect(&mut img, sx, 822, 92, 82, sk_col);
                }
                // HP bar & NP bar at y=996
                fill_rect(&mut img, base_x + 185, 962, 170, 12, [92, 228, 118, 255]);
                fill_rect(&mut img, base_x + 185, 994, 170, 12, [40, 44, 58, 255]);
                let np_w = ((st.np_gauges[s as usize] as u32) * 165) / 100;
                fill_rect(&mut img, base_x + 187, 995, np_w, 10, [248, 186, 56, 255]);
            }

            // Iconic cyan-blue Attack Circle at (1705, 905)
            fill_rect(&mut img, 1605, 815, 205, 185, [28, 162, 242, 255]);
        }
        GameScreenKind::BattleCardSelect => {
            fill_rect(&mut img, 0, 0, 1920, 1080, [24, 22, 44, 255]);
            // 3 Noble Phantasm Cards on top row
            for np in 0..3u32 {
                let nx = 505 + np * 345;
                let np_col = match np {
                    0 => [52, 126, 232, 255],
                    1 => [224, 68, 68, 255],
                    _ => [58, 188, 108, 255],
                };
                fill_rect(&mut img, nx, 165, 235, 310, np_col);
                fill_rect(&mut img, nx + 20, 190, 195, 190, [242, 225, 175, 255]);
            }
            // 5 Command Cards on bottom row (Arts, Buster+Weak, Buster+Weak, Quick, Arts)
            let card_specs: [([u8; 4], bool); 5] = [
                ([44, 118, 236, 255], false), // 1: Arts
                ([228, 56, 56, 255], true),   // 2: Buster + Weak
                ([228, 56, 56, 255], true),   // 3: Buster + Weak
                ([52, 196, 98, 255], false),  // 4: Quick
                ([44, 118, 236, 255], true),  // 5: Arts + Weak
            ];
            let centers = [195u32, 580, 965, 1350, 1730];
            for (idx, &cx) in centers.iter().enumerate() {
                let (col, is_weak) = card_specs[idx];
                fill_rect(&mut img, cx - 125, 585, 250, 340, [40, 44, 66, 255]);
                fill_rect(&mut img, cx - 115, 765, 230, 145, col);
                if is_weak {
                    fill_rect(&mut img, cx + 20, 572, 95, 52, [245, 52, 52, 255]);
                }
            }
        }
        GameScreenKind::BattleResultBond | GameScreenKind::BattleResultDrops => {
            fill_rect(&mut img, 0, 0, 1920, 1080, [18, 28, 56, 255]);
            fill_rect(&mut img, 140, 160, 1640, 710, [30, 44, 82, 255]);
            // Drop item icons
            for i in 0..6u32 {
                fill_rect(&mut img, 210 + i * 210, 260, 165, 165, [222, 185, 74, 255]);
            }
            // Next button bottom-right
            fill_rect(&mut img, 1545, 940, 260, 92, [238, 206, 86, 255]);
        }
        GameScreenKind::RepeatQuestPopup | GameScreenKind::ApRefillPopup => {
            fill_rect(&mut img, 460, 210, 1000, 690, [238, 240, 246, 255]);
            fill_rect(&mut img, 560, 785, 310, 95, [168, 176, 192, 255]);
            fill_rect(&mut img, 1085, 785, 320, 95, [54, 146, 236, 255]);
        }
        GameScreenKind::LotteryScreen => {
            fill_rect(&mut img, 0, 0, 1920, 1080, [44, 24, 58, 255]);
            // Spin 10/100 button on left, Reset pool button top-right
            fill_rect(&mut img, 470, 585, 330, 145, [238, 184, 52, 255]);
            fill_rect(&mut img, 1545, 325, 265, 82, [68, 156, 236, 255]);
        }
        GameScreenKind::FpGachaScreen => {
            fill_rect(&mut img, 0, 0, 1920, 1080, [26, 42, 68, 255]);
            fill_rect(&mut img, 1015, 765, 330, 110, [236, 188, 62, 255]);
        }
        GameScreenKind::CeEnhanceScreen => {
            fill_rect(&mut img, 0, 0, 1920, 1080, [28, 32, 54, 255]);
            for r in 0..4u32 {
                for c in 0..7u32 {
                    fill_rect(
                        &mut img,
                        420 + c * 185,
                        230 + r * 185,
                        155,
                        155,
                        [82, 105, 155, 255],
                    );
                }
            }
        }
        _ => {}
    }

    // Encode synthetic marker on pixel (0, 0) with alpha 254 so vision classifier also reads exact mock screen & wave
    img.put_pixel(0, 0, Rgba([tag_code, st.wave.clamp(1, 3), 0, 254]));
    img
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::CardColor;
    use crate::vision::{analyze_command_cards, analyze_np_bars, classify_screen, detect_active_viewport};

    #[test]
    fn test_mock_fgo_frames_and_vision_pipeline() {
        let mut st = MockSimulatorState {
            enabled: true,
            screen: GameScreenKind::BattleReady,
            wave: 2,
            np_gauges: [100, 80, 50],
            ap_remaining: 80,
            support_scroll_index: 0,
            lottery_items_left: 300,
        };

        let battle_frame = render_mock_fgo_frame(&st);
        let vp = detect_active_viewport(&battle_frame, true);
        let (screen, wave) = classify_screen(&battle_frame, &vp);
        assert_eq!(screen, GameScreenKind::BattleReady);
        assert_eq!(wave, 2);

        let nps = analyze_np_bars(&battle_frame, &vp);
        assert_eq!(nps[0], 100);
        assert!((nps[1] as i32 - 80).abs() <= 4);
        assert!((nps[2] as i32 - 50).abs() <= 4);

        st.screen = GameScreenKind::BattleCardSelect;
        let card_frame = render_mock_fgo_frame(&st);
        let cards = analyze_command_cards(&card_frame, &vp);
        assert_eq!(cards.len(), 5);
        assert_eq!(cards[0].color, CardColor::Arts);
        assert_eq!(cards[1].color, CardColor::Buster);
        assert!(cards[1].is_weak);
        assert_eq!(cards[3].color, CardColor::Quick);
    }
}
