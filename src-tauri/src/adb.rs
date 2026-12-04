use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;

use image::{DynamicImage, RgbaImage};
use tokio::net::TcpStream;
use tokio::process::Command;

use crate::models::{AdbDeviceInfo, AdbDiscoveryStatus, ServerRegion};

/// Common macOS emulator ADB ports: MuMu Player Pro (16384+32*n, 7555) & BlueStacks (5555+10*n).
pub const EMULATOR_PROBE_PORTS: &[u16] = &[16384, 16416, 16448, 7555, 5555, 5565, 5575];

pub struct AdbController {
    pub active_serial: Mutex<Option<String>>,
}

impl Default for AdbController {
    fn default() -> Self {
        Self {
            active_serial: Mutex::new(None),
        }
    }
}

/// Decode uncompressed `adb exec-out screencap` RGBA_8888 stream.
/// Supports both Android <=8 12-byte header `[w, h, fmt]` and Android 9+ 16-byte header `[w, h, fmt, colorspace]`.
pub fn decode_raw_screencap(bytes: &[u8]) -> Option<RgbaImage> {
    if bytes.len() < 16 {
        return None;
    }
    let width = u32::from_le_bytes(bytes[0..4].try_into().ok()?);
    let height = u32::from_le_bytes(bytes[4..8].try_into().ok()?);
    let format = u32::from_le_bytes(bytes[8..12].try_into().ok()?);

    // Android PixelFormat::RGBA_8888 == 1
    if format != 1 || width == 0 || height == 0 || width > 8192 || height > 8192 {
        return None;
    }

    let pixel_bytes = (width as usize).checked_mul(height as usize)?.checked_mul(4)?;
    let header_len = if bytes.len() == 16 + pixel_bytes {
        16
    } else if bytes.len() == 12 + pixel_bytes {
        12
    } else {
        return None;
    };

    RgbaImage::from_raw(width, height, bytes[header_len..header_len + pixel_bytes].to_vec())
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
        candidates.push(
            "/Applications/MuMuPlayerPro.app/Contents/Resources/tools/adb".to_string(),
        );
        // BlueStacks / BlueStacks Air for macOS
        candidates.push("/Applications/BlueStacks.app/Contents/MacOS/hd-adb".to_string());
        candidates.push("/Applications/BlueStacks Air.app/Contents/MacOS/hd-adb".to_string());
        candidates
    }

    pub async fn resolve_adb_binary(&self, custom_path: &str) -> Option<String> {
        for path in Self::candidate_adb_paths(custom_path) {
            if PathBuf::from(&path).is_file() {
                return Some(path);
            }
        }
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

    async fn probe_open_local_emulator_ports() -> Vec<String> {
        let mut open = Vec::new();
        for &port in EMULATOR_PROBE_PORTS {
            let addr = format!("127.0.0.1:{}", port);
            if let Ok(Ok(_)) =
                tokio::time::timeout(Duration::from_millis(120), TcpStream::connect(&addr)).await
            {
                open.push(addr);
            }
        }
        open
    }

    pub async fn discover_devices(&self, custom_adb_path: &str) -> AdbDiscoveryStatus {
        let candidate_paths = Self::candidate_adb_paths(custom_adb_path);
        let resolved_adb_path = self.resolve_adb_binary(custom_adb_path).await;
        let mut devices = Vec::new();

        if let Some(ref adb_bin) = resolved_adb_path {
            // Auto-connect any listening MuMu Pro / BlueStacks local ADB ports
            let open_ports = Self::probe_open_local_emulator_ports().await;
            for addr in open_ports {
                let _ = tokio::time::timeout(
                    Duration::from_secs(2),
                    Command::new(adb_bin).args(["connect", &addr]).output(),
                )
                .await;
            }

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
                            .map(|m| m.replace('_', " "))
                            .unwrap_or_else(|| infer_emulator_label(&serial));

                        let (resolution, fg_app) = if state == "device" {
                            let res = self
                                .query_device_resolution(adb_bin, &serial)
                                .await
                                .unwrap_or_else(|| "1920x1080".to_string());
                            let fg = self
                                .query_foreground_package(adb_bin, &serial)
                                .await
                                .unwrap_or_else(|| "未知前台应用".to_string());
                            (res, fg)
                        } else {
                            ("-".to_string(), state.clone())
                        };

                        devices.push(AdbDeviceInfo {
                            serial,
                            state,
                            model,
                            resolution,
                            foreground_app: fg_app,
                        });
                    }
                }
            }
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
                .find(|d| d.state == "device")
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
        let adb_bin = self.resolve_adb_binary(custom_adb_path).await.ok_or_else(|| {
            "未检测到本机 ADB 程序。请安装 MuMu模拟器Pro / BlueStacks，或执行 `brew install --cask android-platform-tools`，或在系统设置中指定 adb 路径。".to_string()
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
        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未找到 ADB 可执行文件".to_string())?;
        let output = Command::new(&adb_bin)
            .args(["disconnect", address.trim()])
            .output()
            .await
            .map_err(|e| format!("断开失败: {}", e))?;

        let mut active = self.active_serial.lock().unwrap();
        if active.as_deref() == Some(address.trim()) {
            *active = None;
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    pub fn set_active_serial(&self, serial: Option<String>) {
        *self.active_serial.lock().unwrap() = serial;
    }

    pub fn get_active_serial(&self) -> Option<String> {
        self.active_serial.lock().unwrap().clone()
    }

    /// Capture raw screenshot directly into memory.
    /// Fast path: uncompressed RGBA (`adb exec-out screencap`, ~80-150ms).
    /// Fallback: PNG stream (`adb exec-out screencap -p`).
    pub async fn capture_screen(&self, custom_adb_path: &str) -> Result<DynamicImage, String> {
        let serial = self
            .get_active_serial()
            .ok_or_else(|| "当前未选择任何已连接的 ADB 设备".to_string())?;

        let adb_bin = self
            .resolve_adb_binary(custom_adb_path)
            .await
            .ok_or_else(|| "未检测到 ADB 可执行文件".to_string())?;

        if let Ok(raw_out) = Command::new(&adb_bin)
            .args(["-s", &serial, "exec-out", "screencap"])
            .output()
            .await
        {
            if raw_out.status.success() {
                if let Some(rgba) = decode_raw_screencap(&raw_out.stdout) {
                    return Ok(DynamicImage::ImageRgba8(rgba));
                }
            }
        }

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

    /// Ensure FGO package is alive, and relaunch if crashed.
    pub async fn check_or_relaunch_fgo(
        &self,
        custom_adb_path: &str,
        region: ServerRegion,
        relaunch: bool,
    ) -> Result<bool, String> {
        let serial = self
            .get_active_serial()
            .ok_or_else(|| "未连接设备".to_string())?;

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

fn infer_emulator_label(serial: &str) -> String {
    if serial.ends_with(":16384")
        || serial.ends_with(":16416")
        || serial.ends_with(":16448")
        || serial.ends_with(":7555")
    {
        "MuMu 模拟器 Pro".to_string()
    } else if serial.ends_with(":5555") || serial.ends_with(":5565") || serial.ends_with(":5575") {
        "BlueStacks / ADB 模拟器".to_string()
    } else {
        "Android ADB 设备".to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_decode_raw_screencap_v1_and_v2_headers() {
        let (w, h) = (4u32, 3u32);
        let mut pixels = Vec::with_capacity((w * h * 4) as usize);
        for i in 0..(w * h) {
            pixels.extend_from_slice(&[i as u8, 120, 240, 255]);
        }

        // Android <=8 12-byte header
        let mut v1 = Vec::new();
        v1.extend_from_slice(&w.to_le_bytes());
        v1.extend_from_slice(&h.to_le_bytes());
        v1.extend_from_slice(&1u32.to_le_bytes());
        v1.extend_from_slice(&pixels);
        let img1 = decode_raw_screencap(&v1).expect("v1 raw screencap should decode");
        assert_eq!(img1.dimensions(), (4, 3));
        assert_eq!(img1.get_pixel(1, 0).0, [1, 120, 240, 255]);

        // Android 9+ 16-byte header with colorspace
        let mut v2 = Vec::new();
        v2.extend_from_slice(&w.to_le_bytes());
        v2.extend_from_slice(&h.to_le_bytes());
        v2.extend_from_slice(&1u32.to_le_bytes());
        v2.extend_from_slice(&0u32.to_le_bytes());
        v2.extend_from_slice(&pixels);
        let img2 = decode_raw_screencap(&v2).expect("v2 raw screencap should decode");
        assert_eq!(img2.dimensions(), (4, 3));
        assert_eq!(img2.get_pixel(2, 0).0, [2, 120, 240, 255]);

        // Reject non-RGBA8888 format cleanly so caller falls back to PNG
        let mut bad_fmt = v2.clone();
        bad_fmt[8..12].copy_from_slice(&4u32.to_le_bytes());
        assert!(decode_raw_screencap(&bad_fmt).is_none());
    }

    #[test]
    fn test_candidate_paths_include_mumu_and_bluestacks() {
        let paths = AdbController::candidate_adb_paths("");
        assert!(paths.iter().any(|p| p.contains("MuMuPlayer")));
        assert!(paths.iter().any(|p| p.contains("BlueStacks")));
    }
}
