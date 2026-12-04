use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use image::{DynamicImage, ImageFormat, RgbaImage};
use serde::{Deserialize, Serialize};

use crate::models::GameScreenKind;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OcrTextBox {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
    pub confidence: f32,
}

/// Pluggable OCR engine trait (Apple Vision on macOS today; ONNX/Windows OCR later).
pub trait OcrEngine: Send + Sync {
    fn is_available(&self) -> bool;
    fn recognize(&self, img: &RgbaImage) -> Result<Vec<OcrTextBox>, String>;
}

struct PersistentOcrWorker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

impl Drop for PersistentOcrWorker {
    fn drop(&mut self) {
        let _ = writeln!(self.stdin, "__QUIT__");
        let _ = self.stdin.flush();
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

pub struct MacVisionOcr {
    bin_path: Option<PathBuf>,
    worker: Mutex<Option<PersistentOcrWorker>>,
}

static OCR_TEMP_SEQ: AtomicU64 = AtomicU64::new(1);

impl Default for MacVisionOcr {
    fn default() -> Self {
        Self::new()
    }
}

impl MacVisionOcr {
    pub fn new() -> Self {
        let mut candidates: Vec<PathBuf> = Vec::new();
        if let Some(env_path) = option_env!("PAPERMOON_OCR_BIN") {
            candidates.push(PathBuf::from(env_path));
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.join("papermoon_ocr"));
                candidates.push(dir.join("../Resources/papermoon_ocr"));
            }
        }
        let bin_path = candidates.into_iter().find(|p| p.exists());
        Self {
            bin_path,
            worker: Mutex::new(None),
        }
    }

    pub fn resolved_binary(&self) -> Option<&PathBuf> {
        self.bin_path.as_ref()
    }

    fn spawn_worker(bin: &PathBuf) -> Result<PersistentOcrWorker, String> {
        let mut child = Command::new(bin)
            .arg("--serve")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("启动常驻 Apple Vision OCR 进程失败: {}", e))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "无法获取 OCR 进程 stdin".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "无法获取 OCR 进程 stdout".to_string())?;
        Ok(PersistentOcrWorker {
            child,
            stdin,
            stdout: BufReader::new(stdout),
        })
    }

    fn query_worker(
        guard: &mut Option<PersistentOcrWorker>,
        bin: &PathBuf,
        image_path: &PathBuf,
    ) -> Result<String, String> {
        if guard.is_none() {
            *guard = Some(Self::spawn_worker(bin)?);
        }
        let worker = guard.as_mut().unwrap();
        let path_str = image_path.to_string_lossy();
        if writeln!(worker.stdin, "{}", path_str).is_err() || worker.stdin.flush().is_err() {
            *guard = None;
            return Err("OCR 常驻进程管道已关闭".to_string());
        }
        let mut line = String::new();
        match worker.stdout.read_line(&mut line) {
            Ok(n) if n > 0 => Ok(line),
            _ => {
                *guard = None;
                Err("OCR 常驻进程未返回结果".to_string())
            }
        }
    }
}

impl OcrEngine for MacVisionOcr {
    fn is_available(&self) -> bool {
        self.bin_path.is_some()
    }

    fn recognize(&self, img: &RgbaImage) -> Result<Vec<OcrTextBox>, String> {
        let Some(ref bin) = self.bin_path else {
            return Err("macOS Vision OCR helper binary not found".to_string());
        };

        // Downscale to max 960px wide for fast warm-worker latency while keeping CN/JP UI text sharp
        let scaled = if img.width() > 960 {
            let h = ((960.0 / img.width() as f32) * img.height() as f32).round() as u32;
            DynamicImage::ImageRgba8(img.clone()).thumbnail(960, h.max(1))
        } else {
            DynamicImage::ImageRgba8(img.clone())
        };

        let seq = OCR_TEMP_SEQ.fetch_add(1, Ordering::Relaxed);
        let tmp_path = std::env::temp_dir().join(format!(
            "papermoon_ocr_{}_{}.png",
            std::process::id(),
            seq
        ));

        scaled
            .save_with_format(&tmp_path, ImageFormat::Png)
            .map_err(|e| format!("写入 OCR 临时图失败: {}", e))?;

        let raw_line = {
            let mut guard = self.worker.lock().unwrap();
            match Self::query_worker(&mut guard, bin, &tmp_path) {
                Ok(line) => Ok(line),
                Err(_) => Self::query_worker(&mut guard, bin, &tmp_path),
            }
        };
        let _ = std::fs::remove_file(&tmp_path);

        let line = raw_line?;
        serde_json::from_str::<Vec<OcrTextBox>>(line.trim())
            .map_err(|e| format!("解析 OCR JSON 输出失败: {}", e))
    }
}

/// Deterministic CN + JP screen keyword classifier.
/// Modals (NetworkRetry, ApRefill, RepeatQuest, PresentBoxFull) take strict priority
/// over background screens so popups rendered over menus are never misclassified.
pub fn classify_screen_from_ocr(boxes: &[OcrTextBox]) -> Option<GameScreenKind> {
    if boxes.is_empty() {
        return None;
    }

    let joined: String = boxes
        .iter()
        .map(|b| b.text.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    let compact: String = joined.chars().filter(|c| !c.is_whitespace()).collect();
    let lower = compact.to_lowercase();

    let has_any = |keywords: &[&str]| keywords.iter().any(|kw| compact.contains(kw) || lower.contains(kw));

    // 1. Network Retry Popup
    if has_any(&[
        "通信失败",
        "连接服务器失败",
        "通信エラー",
        "リトライ",
        "再試行",
        "重新连接",
    ]) || (has_any(&["通信", "网络"]) && has_any(&["重试", "再次尝试"]))
    {
        return Some(GameScreenKind::NetworkRetryPopup);
    }

    // 2. AP Refill Popup (must match explicit AP / Apple keywords — never guesswork)
    if has_any(&[
        "体力恢复",
        "ap恢复",
        "ap回復",
        "黄金果实",
        "白银果实",
        "赤铜果实",
        "青铜树苗",
        "黄金の果実",
        "白銀の果実",
        "赤銅の果実",
        "青銅の苗木",
        "恢复ap",
    ]) {
        return Some(GameScreenKind::ApRefillPopup);
    }

    // 3. Repeat Quest Popup
    if has_any(&[
        "连续出击",
        "連続出撃",
        "再次挑战",
        "もう一度挑戦",
        "相同队伍再次出击",
    ]) {
        return Some(GameScreenKind::RepeatQuestPopup);
    }

    // 4. Present Box / Warehouse Full Popup
    if has_any(&["礼物盒", "灵基保管室", "プレゼントボックス", "所持枠"])
        && has_any(&["已满", "上限", "いっぱい", "超え", "整理"])
    {
        return Some(GameScreenKind::PresentBoxFullPopup);
    }

    // 5. Party Confirm Screen
    if has_any(&[
        "开始任务",
        "クエスト開始",
        "开始战斗",
        "出击确认",
        "队伍编成",
        "パーティ編成",
    ]) {
        return Some(GameScreenKind::PartyConfirm);
    }

    // 6. Support Selection Screen
    if has_any(&[
        "选择助战",
        "助战选择",
        "サポート選択",
        "更新列表",
        "リスト更新",
        "助战筛选",
    ]) {
        return Some(GameScreenKind::SupportSelect);
    }

    // 7. Battle Result — Bond / Master EXP
    if has_any(&[
        "与从者的羁绊",
        "羁绊点数",
        "絆ポイント",
        "魔术礼装经验",
        "魔術礼装exp",
        "御主经验",
        "マスターexp",
        "获得羁绊",
    ]) {
        return Some(GameScreenKind::BattleResultBond);
    }

    // 8. Battle Result — Drops / Spoils
    if has_any(&["战利品", "獲得戦利品", "获得战利品", "戦利品"])
        || (has_any(&["获得qp", "獲得qp", "掉落"]) && has_any(&["下一步", "次へ", "next"]))
    {
        return Some(GameScreenKind::BattleResultDrops);
    }

    // 9. Lottery / FP Gacha / CE Enhance
    if has_any(&["重置奖品", "プレゼントをリセット", "抽取100次", "100回引く"]) {
        return Some(GameScreenKind::LotteryScreen);
    }
    if has_any(&["友情点召唤", "フレンドポイント召喚"]) {
        return Some(GameScreenKind::FpGachaScreen);
    }
    if has_any(&["概念礼装强化", "概念礼装強化"]) {
        return Some(GameScreenKind::CeEnhanceScreen);
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_boxes(texts: &[&str]) -> Vec<OcrTextBox> {
        texts
            .iter()
            .map(|t| OcrTextBox {
                text: (*t).to_string(),
                x: 0.1,
                y: 0.1,
                w: 0.3,
                h: 0.08,
                confidence: 0.99,
            })
            .collect()
    }

    #[test]
    fn test_classify_all_cn_and_jp_screens() {
        // CN
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["选择助战", "更新列表"])),
            Some(GameScreenKind::SupportSelect)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["队伍编成", "开始任务"])),
            Some(GameScreenKind::PartyConfirm)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["AP恢复", "黄金果实", "白银果实"])),
            Some(GameScreenKind::ApRefillPopup)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["连续出击", "关闭"])),
            Some(GameScreenKind::RepeatQuestPopup)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["与从者的羁绊", "羁绊点数"])),
            Some(GameScreenKind::BattleResultBond)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["获得战利品", "下一步"])),
            Some(GameScreenKind::BattleResultDrops)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["通信失败", "重试"])),
            Some(GameScreenKind::NetworkRetryPopup)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["礼物盒已满", "请整理"])),
            Some(GameScreenKind::PresentBoxFullPopup)
        );

        // JP
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["サポート選択", "リスト更新"])),
            Some(GameScreenKind::SupportSelect)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["パーティ編成", "クエスト開始"])),
            Some(GameScreenKind::PartyConfirm)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["AP回復", "黄金の果実"])),
            Some(GameScreenKind::ApRefillPopup)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["連続出撃", "閉じる"])),
            Some(GameScreenKind::RepeatQuestPopup)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["絆ポイント", "マスターEXP"])),
            Some(GameScreenKind::BattleResultBond)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["獲得戦利品", "次へ"])),
            Some(GameScreenKind::BattleResultDrops)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["通信エラー", "リトライ"])),
            Some(GameScreenKind::NetworkRetryPopup)
        );
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["プレゼントボックス", "上限を超えています"])),
            Some(GameScreenKind::PresentBoxFullPopup)
        );

        // Modal precedence: ApRefillPopup rendered OVER SupportSelect must resolve to ApRefillPopup
        assert_eq!(
            classify_screen_from_ocr(&mk_boxes(&["选择助战", "AP恢复", "黄金果实"])),
            Some(GameScreenKind::ApRefillPopup)
        );
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn test_macos_vision_ocr_binary_executes_cleanly() {
        let ocr = MacVisionOcr::new();
        assert!(
            ocr.is_available(),
            "Expected papermoon_ocr Swift binary to be built on macOS"
        );
        let blank = RgbaImage::from_pixel(320, 180, image::Rgba([20, 24, 36, 255]));
        // First call warms persistent worker; second call runs hot on the same process
        let res1 = ocr.recognize(&blank).expect("Warm-up Apple Vision OCR should succeed");
        assert!(res1.is_empty());
        let t0 = std::time::Instant::now();
        let res2 = ocr.recognize(&blank).expect("Hot Apple Vision OCR should succeed");
        assert!(res2.is_empty());
        assert!(
            t0.elapsed().as_millis() < 2000,
            "Hot persistent OCR call should be fast, got {:?}",
            t0.elapsed()
        );
    }
}
