use image::{DynamicImage, Rgba, RgbaImage};
use rand::Rng;

use crate::models::{
    AppleType, CalibrationOverlay, CalibrationPoint, CalibrationRect, CardColor, CardPriorityMode,
    CardStrategy, DetectedCardInfo, GameScreenKind, ScreenRotation, ServerRegion, SupportClassTab,
    ViewportInfo,
};
use crate::ocr::{classify_screen_from_ocr, OcrEngine};

pub const REF_WIDTH: f32 = 1920.0;
pub const REF_HEIGHT: f32 = 1080.0;

/// Rotate raw screenshot according to user's rotation setting (e.g., BBchannel's 右转90度).
pub fn apply_rotation(img: DynamicImage, rotation: ScreenRotation) -> DynamicImage {
    match rotation {
        ScreenRotation::Deg0 => img,
        ScreenRotation::Deg90 => img.rotate90(),
        ScreenRotation::Deg180 => img.rotate180(),
        ScreenRotation::Deg270 => img.rotate270(),
    }
}

/// Detect active 16:9 game viewport inside notched / ultrawide / tablet screens (异形屏适配).
pub fn detect_active_viewport(img: &RgbaImage, notch_adaptation: bool) -> ViewportInfo {
    let (raw_w, raw_h) = img.dimensions();
    if raw_w == 0 || raw_h == 0 {
        return ViewportInfo {
            raw_width: raw_w,
            raw_height: raw_h,
            offset_x: 0,
            offset_y: 0,
            active_width: 1920,
            active_height: 1080,
            is_notch_adapted: false,
        };
    }

    if !notch_adaptation {
        return ViewportInfo {
            raw_width: raw_w,
            raw_height: raw_h,
            offset_x: 0,
            offset_y: 0,
            active_width: raw_w,
            active_height: raw_h,
            is_notch_adapted: false,
        };
    }

    // Scan left/right black bars (pillarbox / notch cutout margin)
    let sample_ys = [raw_h / 4, raw_h / 2, (raw_h * 3) / 4];
    let mut left_bar = 0u32;
    let max_scan_x = raw_w / 5;
    for x in 0..max_scan_x {
        let is_black = sample_ys.iter().all(|&y| {
            let p = img.get_pixel(x, y);
            p[0] < 16 && p[1] < 16 && p[2] < 20
        });
        if is_black {
            left_bar = x + 1;
        } else {
            break;
        }
    }

    let mut right_bar = 0u32;
    for dx in 0..max_scan_x {
        let x = raw_w - 1 - dx;
        let is_black = sample_ys.iter().all(|&y| {
            let p = img.get_pixel(x, y);
            p[0] < 16 && p[1] < 16 && p[2] < 20
        });
        if is_black {
            right_bar = dx + 1;
        } else {
            break;
        }
    }

    let inner_w = raw_w.saturating_sub(left_bar + right_bar).max(1);
    let inner_h = raw_h;
    let target_ratio = REF_WIDTH / REF_HEIGHT;
    let current_ratio = inner_w as f32 / inner_h as f32;

    if (current_ratio - target_ratio).abs() < 0.02 {
        ViewportInfo {
            raw_width: raw_w,
            raw_height: raw_h,
            offset_x: left_bar,
            offset_y: 0,
            active_width: inner_w,
            active_height: inner_h,
            is_notch_adapted: left_bar > 0 || right_bar > 0,
        }
    } else if current_ratio > target_ratio {
        // Ultrawide (e.g., 2400x1080): FGO centers 16:9 UI horizontally for core HUD
        let active_w = ((inner_h as f32 * target_ratio).round() as u32).min(inner_w);
        let extra_x = (inner_w - active_w) / 2;
        ViewportInfo {
            raw_width: raw_w,
            raw_height: raw_h,
            offset_x: left_bar + extra_x,
            offset_y: 0,
            active_width: active_w,
            active_height: inner_h,
            is_notch_adapted: true,
        }
    } else {
        // Taller than 16:9 (e.g., 16:10 or 4:3 tablet): FGO letterboxes top & bottom
        let active_h = ((inner_w as f32 / target_ratio).round() as u32).min(inner_h);
        let extra_y = (inner_h - active_h) / 2;
        ViewportInfo {
            raw_width: raw_w,
            raw_height: raw_h,
            offset_x: left_bar,
            offset_y: extra_y,
            active_width: inner_w,
            active_height: active_h,
            is_notch_adapted: true,
        }
    }
}

/// Convert a normalized 1920x1080 point to physical ADB input coordinates.
pub fn map_ref_to_device(
    ref_x: i32,
    ref_y: i32,
    viewport: &ViewportInfo,
    rotation: ScreenRotation,
    jitter: bool,
) -> (i32, i32) {
    let mut rx = ref_x as f32;
    let mut ry = ref_y as f32;

    if jitter {
        let mut rng = rand::thread_rng();
        rx += rng.gen_range(-3.0..=3.0);
        ry += rng.gen_range(-3.0..=3.0);
    }

    let vx = viewport.offset_x as f32 + (rx / REF_WIDTH) * viewport.active_width as f32;
    let vy = viewport.offset_y as f32 + (ry / REF_HEIGHT) * viewport.active_height as f32;

    let x = vx.round().clamp(0.0, viewport.raw_width.saturating_sub(1) as f32) as i32;
    let y = vy.round().clamp(0.0, viewport.raw_height.saturating_sub(1) as f32) as i32;

    let w = viewport.raw_width as i32;
    let h = viewport.raw_height as i32;

    // Inverse rotation back to unrotated device buffer coordinates if needed
    match rotation {
        ScreenRotation::Deg0 => (x, y),
        ScreenRotation::Deg90 => (y, (w - 1 - x).max(0)),
        ScreenRotation::Deg180 => ((w - 1 - x).max(0), (h - 1 - y).max(0)),
        ScreenRotation::Deg270 => ((h - 1 - y).max(0), x),
    }
}

/// Crop a rectangular ROI defined in 1920x1080 reference space from an active screenshot.
pub fn crop_ref_roi(
    img: &RgbaImage,
    viewport: &ViewportInfo,
    rx: u32,
    ry: u32,
    rw: u32,
    rh: u32,
) -> RgbaImage {
    let sx = viewport.offset_x + ((rx as f32 / REF_WIDTH) * viewport.active_width as f32) as u32;
    let sy = viewport.offset_y + ((ry as f32 / REF_HEIGHT) * viewport.active_height as f32) as u32;
    let sw = (((rw as f32 / REF_WIDTH) * viewport.active_width as f32) as u32).max(1);
    let sh = (((rh as f32 / REF_HEIGHT) * viewport.active_height as f32) as u32).max(1);

    let clamped_x = sx.min(img.width().saturating_sub(1));
    let clamped_y = sy.min(img.height().saturating_sub(1));
    let clamped_w = sw.min(img.width().saturating_sub(clamped_x)).max(1);
    let clamped_h = sh.min(img.height().saturating_sub(clamped_y)).max(1);

    image::imageops::crop_imm(img, clamped_x, clamped_y, clamped_w, clamped_h).to_image()
}

/// Reference 1920x1080 coordinates for FGO (CN primary, JP/TW compatible).
pub struct FgoCoords;

impl FgoCoords {
    pub fn support_class_tab(tab: SupportClassTab, special_shift: bool) -> (i32, i32) {
        let base_x = match tab {
            SupportClassTab::All => 136,
            SupportClassTab::Saber => 210,
            SupportClassTab::Archer => 284,
            SupportClassTab::Lancer => 358,
            SupportClassTab::Rider => 432,
            SupportClassTab::Caster => 506,
            SupportClassTab::Assassin => 580,
            SupportClassTab::Berserker => 654,
            SupportClassTab::Extra => 728,
            SupportClassTab::Mix => 802,
        };
        // Main story quests with recommended story support button push class icons right by ~74px
        let shift = if special_shift { 74 } else { 0 };
        (base_x + shift, 192)
    }

    pub fn support_refresh_btn() -> (i32, i32) {
        (1265, 192)
    }

    pub fn support_refresh_confirm() -> (i32, i32) {
        (1245, 838)
    }

    pub fn support_slot_center(row: usize) -> (i32, i32) {
        let y = match row {
            0 => 415,
            1 => 695,
            _ => 935,
        };
        (860, y)
    }

    pub fn party_start_quest_btn() -> (i32, i32) {
        (1755, 1005)
    }

    pub fn apple_option(apple: AppleType, _region: ServerRegion) -> (i32, i32) {
        match apple {
            AppleType::SaintQuartz => (960, 325),
            AppleType::Gold => (960, 475),
            AppleType::Silver => (960, 630),
            AppleType::Bronze => (960, 790),
            AppleType::BlueSapling => (960, 885),
        }
    }

    pub fn apple_confirm_btn() -> (i32, i32) {
        (1248, 838)
    }

    pub fn battle_attack_btn() -> (i32, i32) {
        (1705, 905)
    }

    pub fn battle_speed_btn() -> (i32, i32) {
        (1765, 85)
    }

    /// Servant skill button in 1920x1080 space: slot in 1..=3, skill in 1..=3
    pub fn servant_skill(slot: u8, skill: u8) -> (i32, i32) {
        let slot_idx = (slot.saturating_sub(1).min(2)) as i32;
        let skill_idx = (skill.saturating_sub(1).min(2)) as i32;
        let group_base_x = 108 + slot_idx * 476;
        let x = group_base_x + skill_idx * 134;
        (x, 862)
    }

    /// Single-target skill ally selection popup (1..=3)
    pub fn skill_target_ally(target_slot: u8) -> (i32, i32) {
        match target_slot {
            1 => (480, 650),
            2 => (960, 650),
            _ => (1440, 650),
        }
    }

    /// Multi-choice skill popup (e.g., Space Ishtar / Kukulkan)
    pub fn skill_sub_choice(choice_index: u8, total_choices: u8) -> (i32, i32) {
        if total_choices <= 2 {
            match choice_index {
                1 => (635, 560),
                _ => (1285, 560),
            }
        } else {
            match choice_index {
                1 => (460, 560),
                2 => (960, 560),
                _ => (1460, 560),
            }
        }
    }

    pub fn master_menu_btn() -> (i32, i32) {
        (1792, 472)
    }

    pub fn master_skill(skill: u8) -> (i32, i32) {
        match skill {
            1 => (1352, 472),
            2 => (1485, 472),
            _ => (1618, 472),
        }
    }

    /// Order Change (换人服) slot coordinates: 1..=3 front, 4..=6 back
    pub fn order_change_slot(slot: u8) -> (i32, i32) {
        let x = match slot {
            1 => 205,
            2 => 505,
            3 => 805,
            4 => 1115,
            5 => 1415,
            _ => 1715,
        };
        (x, 525)
    }

    pub fn order_change_confirm() -> (i32, i32) {
        (960, 940)
    }

    pub fn command_spell_menu_btn() -> (i32, i32) {
        (1805, 225)
    }

    pub fn command_spell_option(full_np: bool) -> (i32, i32) {
        if full_np {
            (1160, 460) // 宝具解放 (NP +100%)
        } else {
            (1160, 650) // 灵基修复 (HP Full)
        }
    }

    pub fn command_spell_confirm() -> (i32, i32) {
        (1245, 838)
    }

    pub fn enemy_target(enemy_index: u8) -> (i32, i32) {
        match enemy_index {
            1 => (190, 95),
            2 => (560, 95),
            _ => (910, 95),
        }
    }

    pub fn np_card(slot: u8) -> (i32, i32) {
        match slot {
            1 => (620, 320),
            2 => (965, 320),
            _ => (1310, 320),
        }
    }

    pub fn command_card(card_index: u8) -> (i32, i32) {
        match card_index {
            1 => (195, 765),
            2 => (580, 765),
            3 => (965, 765),
            4 => (1350, 765),
            _ => (1730, 765),
        }
    }

    pub fn result_tap_next() -> (i32, i32) {
        (1665, 985)
    }

    pub fn repeat_quest_confirm() -> (i32, i32) {
        (1255, 845)
    }

    pub fn network_retry_btn() -> (i32, i32) {
        (1245, 838)
    }

    pub fn lottery_spin_btn() -> (i32, i32) {
        (635, 655)
    }

    pub fn lottery_reset_btn() -> (i32, i32) {
        (1680, 365)
    }

    pub fn lottery_reset_confirm() -> (i32, i32) {
        (1245, 838)
    }

    pub fn lottery_reset_close() -> (i32, i32) {
        (960, 838)
    }

    pub fn fp_summon_10_btn() -> (i32, i32) {
        (1180, 820)
    }

    pub fn fp_summon_confirm_btn() -> (i32, i32) {
        (1245, 838)
    }

    pub fn fp_continue_summon_btn() -> (i32, i32) {
        (1165, 995)
    }
}

/// Convert RGB [0..255] to HSV: H in [0..360), S in [0..1], V in [0..1]
pub fn rgb_to_hsv(r: u8, g: u8, b: u8) -> (f32, f32, f32) {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;

    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let delta = max - min;

    let h = if delta < 1e-5 {
        0.0
    } else if (max - rf).abs() < 1e-5 {
        60.0 * (((gf - bf) / delta).rem_euclid(6.0))
    } else if (max - gf).abs() < 1e-5 {
        60.0 * (((bf - rf) / delta) + 2.0)
    } else {
        60.0 * (((rf - gf) / delta) + 4.0)
    };

    let s = if max < 1e-5 { 0.0 } else { delta / max };
    (h, s, max)
}

/// Normalized Cross-Correlation (NCC) template matching inside a cropped search region.
/// Returns `(score, best_x, best_y)` where score is in `[-1.0, 1.0]`.
pub fn match_template_ncc(search_area: &RgbaImage, template: &RgbaImage) -> (f32, u32, u32) {
    let (sw, sh) = search_area.dimensions();
    let (tw, th) = template.dimensions();
    if tw == 0 || th == 0 || sw < tw || sh < th {
        return (0.0, 0, 0);
    }

    // Downsample step of 2 for larger templates keeps search < 3ms on Apple Silicon
    let step = if tw >= 48 && th >= 48 { 2 } else { 1 };
    let mut tpl_vals = Vec::with_capacity(((tw / step) * (th / step)) as usize);
    let mut tpl_sum = 0.0f32;
    let mut tpl_r = 0.0f32;
    let mut tpl_g = 0.0f32;
    let mut tpl_b = 0.0f32;

    let mut y = 0;
    while y < th {
        let mut x = 0;
        while x < tw {
            let p = template.get_pixel(x, y);
            let lum = 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32;
            tpl_vals.push((x, y, lum));
            tpl_sum += lum;
            tpl_r += p[0] as f32;
            tpl_g += p[1] as f32;
            tpl_b += p[2] as f32;
            x += step;
        }
        y += step;
    }

    let n = tpl_vals.len() as f32;
    if n < 4.0 {
        return (0.0, 0, 0);
    }
    let tpl_mean = tpl_sum / n;
    let tpl_norm_sq: f32 = tpl_vals
        .iter()
        .map(|(_, _, v)| (v - tpl_mean).powi(2))
        .sum();
    if tpl_norm_sq < 1e-3 {
        return (0.0, 0, 0);
    }
    let tpl_norm = tpl_norm_sq.sqrt();
    tpl_r /= n;
    tpl_g /= n;
    tpl_b /= n;

    let mut best_score = -1.0f32;
    let mut best_pos = (0u32, 0u32);
    let stride = if (sw - tw) > 40 || (sh - th) > 40 { 2 } else { 1 };

    let mut oy = 0;
    while oy <= sh - th {
        let mut ox = 0;
        while ox <= sw - tw {
            let mut img_sum = 0.0f32;
            let mut ir = 0.0f32;
            let mut ig = 0.0f32;
            let mut ib = 0.0f32;
            for &(tx, ty, _) in &tpl_vals {
                let p = search_area.get_pixel(ox + tx, oy + ty);
                let lum = 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32;
                img_sum += lum;
                ir += p[0] as f32;
                ig += p[1] as f32;
                ib += p[2] as f32;
            }
            let img_mean = img_sum / n;
            let mut cross = 0.0f32;
            let mut img_norm_sq = 0.0f32;
            for &(tx, ty, tv) in &tpl_vals {
                let p = search_area.get_pixel(ox + tx, oy + ty);
                let lum = 0.299 * p[0] as f32 + 0.587 * p[1] as f32 + 0.114 * p[2] as f32;
                let di = lum - img_mean;
                cross += di * (tv - tpl_mean);
                img_norm_sq += di * di;
            }
            if img_norm_sq > 1e-3 {
                let ncc = cross / (img_norm_sq.sqrt() * tpl_norm);
                // Color mean sanity penalty to reject grayscale lookalikes of wrong color
                let color_diff = ((ir / n - tpl_r).abs()
                    + (ig / n - tpl_g).abs()
                    + (ib / n - tpl_b).abs())
                    / (3.0 * 255.0);
                let combined = ncc - color_diff * 0.35;
                if combined > best_score {
                    best_score = combined;
                    best_pos = (ox, oy);
                }
            }
            ox += stride;
        }
        oy += stride;
    }

    (best_score, best_pos.0, best_pos.1)
}

/// Detect MLB (满破礼装) emerald-green star at the bottom-right of a Support CE slot.
pub fn detect_mlb_star(ce_badge_roi: &RgbaImage) -> bool {
    let (w, h) = ce_badge_roi.dimensions();
    if w == 0 || h == 0 {
        return false;
    }
    let mut green_star_pixels = 0u32;
    let total = w * h;
    for p in ce_badge_roi.pixels() {
        let (hue, sat, val) = rgb_to_hsv(p[0], p[1], p[2]);
        // FGO MLB star is bright yellow-green / emerald (H ~ 85..155, high S & V)
        if (80.0..=162.0).contains(&hue) && sat > 0.42 && val > 0.58 {
            green_star_pixels += 1;
        }
    }
    (green_star_pixels as f32 / total as f32) > 0.12
}

/// Detect whether a support skill badge shows level 10 (gold/bright '10' glyph signature).
pub fn detect_skill_level_10(skill_badge_roi: &RgbaImage) -> bool {
    let (w, h) = skill_badge_roi.dimensions();
    if w == 0 || h == 0 {
        return false;
    }
    let mut bright_gold_white = 0u32;
    for p in skill_badge_roi.pixels() {
        let (hue, sat, val) = rgb_to_hsv(p[0], p[1], p[2]);
        let is_gold = (28.0..=62.0).contains(&hue) && sat > 0.30 && val > 0.72;
        let is_crisp_white = sat < 0.22 && val > 0.88;
        if is_gold || is_crisp_white {
            bright_gold_white += 1;
        }
    }
    (bright_gold_white as f32 / (w * h) as f32) > 0.18
}

/// Estimate NP gauge percentage (0..=100) for the 3 frontline servants.
pub fn analyze_np_bars(img: &RgbaImage, viewport: &ViewportInfo) -> [u8; 3] {
    // NP horizontal bar spans ~165px in 1920x1080 space under each servant status box
    let bar_starts = [245u32, 720u32, 1195u32];
    let bar_y = 996u32;
    let bar_w = 165u32;
    let mut result = [0u8; 3];

    for (idx, &start_x) in bar_starts.iter().enumerate() {
        let roi = crop_ref_roi(img, viewport, start_x, bar_y, bar_w, 8);
        let rw = roi.width().max(1);
        let rh = roi.height().max(1);
        let mut lit_cols = 0u32;
        for x in 0..rw {
            let mut col_lit = false;
            for y in 0..rh {
                let p = roi.get_pixel(x, y);
                let (hue, sat, val) = rgb_to_hsv(p[0], p[1], p[2]);
                // Filled NP gauge is bright orange/yellow/gold/white (val > 0.55)
                if val > 0.56 && (sat < 0.25 || (15.0..=68.0).contains(&hue)) {
                    col_lit = true;
                    break;
                }
            }
            if col_lit {
                lit_cols += 1;
            }
        }
        let pct = ((lit_cols as f32 / rw as f32) * 100.0).round() as u8;
        result[idx] = if pct >= 94 { 100 } else { pct };
    }
    result
}

/// Frontline Servant reference portrait for 3-way Command Card owner attribution.
pub struct FrontlineFaceRef {
    pub slot: u8,
    pub servant_id: String,
    pub face_img: RgbaImage,
}

/// Resize an image into a small normalized 36x36 tile and compute cosine-style RGB correlation.
fn portrait_similarity(a: &RgbaImage, b: &RgbaImage) -> f32 {
    let ta = image::imageops::resize(a, 36, 36, image::imageops::FilterType::Triangle);
    let tb = image::imageops::resize(b, 36, 36, image::imageops::FilterType::Triangle);
    let n = (36 * 36 * 3) as f32;
    let mut sum_a = 0.0f32;
    let mut sum_b = 0.0f32;
    let mut vals_a = Vec::with_capacity(36 * 36 * 3);
    let mut vals_b = Vec::with_capacity(36 * 36 * 3);

    for (pa, pb) in ta.pixels().zip(tb.pixels()) {
        for ch in 0..3 {
            let va = pa[ch] as f32;
            let vb = pb[ch] as f32;
            sum_a += va;
            sum_b += vb;
            vals_a.push(va);
            vals_b.push(vb);
        }
    }
    let mean_a = sum_a / n;
    let mean_b = sum_b / n;
    let mut cross = 0.0f32;
    let mut na = 0.0f32;
    let mut nb = 0.0f32;
    for (va, vb) in vals_a.into_iter().zip(vals_b.into_iter()) {
        let da = va - mean_a;
        let db = vb - mean_b;
        cross += da * db;
        na += da * da;
        nb += db * db;
    }
    if na < 1e-3 || nb < 1e-3 {
        return -1.0;
    }
    cross / (na.sqrt() * nb.sqrt())
}

/// Analyze the 5 command cards (Color: Buster/Arts/Quick + Owner Character via 3-way frontline face match).
pub fn analyze_command_cards(img: &RgbaImage, viewport: &ViewportInfo) -> Vec<DetectedCardInfo> {
    analyze_command_cards_with_owners(img, viewport, &[])
}

pub fn analyze_command_cards_with_owners(
    img: &RgbaImage,
    viewport: &ViewportInfo,
    frontline_faces: &[FrontlineFaceRef],
) -> Vec<DetectedCardInfo> {
    let centers = [195u32, 580, 965, 1350, 1730];
    let mut cards = Vec::with_capacity(5);

    for (i, &cx) in centers.iter().enumerate() {
        // Lower banner of command card holds the iconic Red/Blue/Green text & background
        let color_roi = crop_ref_roi(img, viewport, cx.saturating_sub(80), 790, 160, 105);
        let mut r_votes = 0u32;
        let mut b_votes = 0u32;
        let mut g_votes = 0u32;

        for p in color_roi.pixels() {
            let (hue, sat, val) = rgb_to_hsv(p[0], p[1], p[2]);
            if sat > 0.38 && val > 0.35 {
                if !(28.0..335.0).contains(&hue) {
                    r_votes += 1;
                } else if (185.0..=255.0).contains(&hue) {
                    b_votes += 1;
                } else if (80.0..=165.0).contains(&hue) {
                    g_votes += 1;
                }
            }
        }

        let max_v = r_votes.max(b_votes).max(g_votes);
        let color = if max_v < 15 {
            CardColor::Unknown
        } else if max_v == r_votes {
            CardColor::Buster
        } else if max_v == b_votes {
            CardColor::Arts
        } else {
            CardColor::Quick
        };

        // 3-way Owner Character match on the card's Servant bust/face zone
        let mut owner_slot = None;
        let mut owner_servant_id = None;
        if !frontline_faces.is_empty() && color != CardColor::Unknown {
            let face_roi = crop_ref_roi(img, viewport, cx.saturating_sub(76), 620, 152, 132);
            let mut best_score = 0.22f32;
            for fref in frontline_faces {
                let score = portrait_similarity(&face_roi, &fref.face_img);
                if score > best_score {
                    best_score = score;
                    owner_slot = Some(fref.slot);
                    owner_servant_id = Some(fref.servant_id.clone());
                }
            }
        }

        cards.push(DetectedCardInfo {
            index: (i + 1) as u8,
            color,
            owner_slot,
            owner_servant_id,
            is_weak: false,
            is_resist: false,
        });
    }

    cards
}

/// Choose optimal normal command cards (`1..=5`) based on **Owner Character + Color**.
pub fn pick_command_cards(
    detected: &[DetectedCardInfo],
    strategy: &CardStrategy,
    needed_count: usize,
) -> Vec<u8> {
    if needed_count == 0 {
        return Vec::new();
    }

    // Check if a 3-of-a-kind color chain exists when SameColorChain is selected
    let dominant_chain_color = if strategy.priority == CardPriorityMode::SameColorChain {
        let mut counts = [
            (CardColor::Buster, 0),
            (CardColor::Arts, 0),
            (CardColor::Quick, 0),
        ];
        for c in detected {
            for entry in &mut counts {
                if c.color == entry.0 {
                    entry.1 += 1;
                }
            }
        }
        counts
            .into_iter()
            .filter(|(_, cnt)| *cnt >= needed_count)
            .max_by_key(|(_, cnt)| *cnt)
            .map(|(col, _)| col)
    } else {
        None
    };

    // Check if a single frontline character has enough cards to form a Brave Chain
    let brave_chain_owner = if strategy.prefer_same_owner_brave_chain && needed_count >= 2 {
        let slots = if strategy.preferred_slots.is_empty() {
            vec![1u8, 2, 3]
        } else {
            strategy.preferred_slots.clone()
        };
        slots.into_iter().find(|&slot| {
            detected
                .iter()
                .filter(|c| c.owner_slot == Some(slot))
                .count()
                >= needed_count
        })
    } else {
        None
    };

    let owner_weight = match strategy.priority {
        CardPriorityMode::OwnerFirst => 280,
        _ => 110,
    };

    let mut scored: Vec<(i32, u8)> = detected
        .iter()
        .map(|card| {
            let mut score = 0i32;

            // 1) Owner Character slot preference (1st preferred > 2nd > 3rd)
            if let Some(slot) = card.owner_slot {
                if let Some(pos) = strategy.preferred_slots.iter().position(|&s| s == slot) {
                    let rank_bonus = (3i32.saturating_sub(pos as i32)).max(1);
                    score += rank_bonus * owner_weight;
                }
                if brave_chain_owner == Some(slot) {
                    score += 180;
                }
            }

            // 2) Same-color chain bonus
            if let Some(chain_col) = dominant_chain_color {
                if card.color == chain_col {
                    score += 360;
                }
            }

            // 3) Card Color priority
            score += match strategy.priority {
                CardPriorityMode::BusterFirst
                | CardPriorityMode::SameColorChain
                | CardPriorityMode::OwnerFirst
                | CardPriorityMode::WeakFirst => match card.color {
                    CardColor::Buster => 140,
                    CardColor::Arts => 90,
                    CardColor::Quick => 55,
                    CardColor::Unknown => 10,
                },
                CardPriorityMode::ArtsFirst => match card.color {
                    CardColor::Arts => 140,
                    CardColor::Buster => 90,
                    CardColor::Quick => 55,
                    CardColor::Unknown => 10,
                },
                CardPriorityMode::QuickFirst => match card.color {
                    CardColor::Quick => 140,
                    CardColor::Arts => 90,
                    CardColor::Buster => 65,
                    CardColor::Unknown => 10,
                },
            };

            (score, card.index)
        })
        .collect();

    scored.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
    scored.into_iter().take(needed_count).map(|(_, idx)| idx).collect()
}

/// Dual-channel screen classifier:
/// - Channel 1 (Fast ~3ms): deterministic HSV anchors for BattleReady (Attack circle) & BattleCardSelect (5 cards).
/// - Channel 2 (Accurate ~30ms): native macOS Apple Vision OCR for menus, results, and safety-critical popups (AP Refill / Repeat / Retry).
pub fn classify_screen_with_ocr(
    img: &RgbaImage,
    viewport: &ViewportInfo,
    ocr: Option<&dyn OcrEngine>,
) -> (GameScreenKind, u8) {
    // Channel 1A: Attack blue-cyan circle at bottom-right (1705, 905)
    let atk_roi = crop_ref_roi(img, viewport, 1650, 855, 110, 95);
    let mut cyan_blue_atk = 0u32;
    for p in atk_roi.pixels() {
        let (h, s, v) = rgb_to_hsv(p[0], p[1], p[2]);
        if (175.0..=235.0).contains(&h) && s > 0.45 && v > 0.50 {
            cyan_blue_atk += 1;
        }
    }
    let atk_ratio = cyan_blue_atk as f32 / (atk_roi.width() * atk_roi.height()).max(1) as f32;
    if atk_ratio > 0.28 {
        let wave = estimate_wave_number(img, viewport);
        return (GameScreenKind::BattleReady, wave);
    }

    // Channel 1B: Command card selection screen (at least 4 Buster/Arts/Quick cards recognized)
    let cards = analyze_command_cards(img, viewport);
    let recognized_cards = cards.iter().filter(|c| c.color != CardColor::Unknown).count();
    if recognized_cards >= 4 {
        let wave = estimate_wave_number(img, viewport);
        return (GameScreenKind::BattleCardSelect, wave);
    }

    // Channel 2: Native OCR on active 16:9 viewport for non-battle screens & modals
    if let Some(engine) = ocr.filter(|e| e.is_available()) {
        let active_crop = crop_ref_roi(img, viewport, 0, 0, 1920, 1080);
        if let Ok(boxes) = engine.recognize(&active_crop) {
            if let Some(kind) = classify_screen_from_ocr(&boxes) {
                let wave = if matches!(
                    kind,
                    GameScreenKind::BattleResultBond | GameScreenKind::BattleResultDrops
                ) {
                    3
                } else {
                    1
                };
                return (kind, wave);
            }
            // When OCR ran cleanly and found no popup text, never fall back to white-box modal guesses
            return (GameScreenKind::Unknown, 1);
        }
    }

    // Heuristic fallback (used only when OCR is unavailable)
    let sup_bar = crop_ref_roi(img, viewport, 100, 160, 760, 64);
    let mut gold_blue_icons = 0u32;
    for p in sup_bar.pixels() {
        let (h, s, v) = rgb_to_hsv(p[0], p[1], p[2]);
        if ((195.0..=240.0).contains(&h) || (32.0..=56.0).contains(&h)) && s > 0.35 && v > 0.45 {
            gold_blue_icons += 1;
        }
    }
    let sup_ratio = gold_blue_icons as f32 / (sup_bar.width() * sup_bar.height()).max(1) as f32;
    let mid_list = crop_ref_roi(img, viewport, 300, 350, 900, 120);
    let mid_bright = mid_list
        .pixels()
        .filter(|p| p[0] > 185 && p[1] > 185 && p[2] > 180)
        .count() as f32
        / (mid_list.width() * mid_list.height()).max(1) as f32;
    if sup_ratio > 0.22 && mid_bright > 0.25 {
        return (GameScreenKind::SupportSelect, 1);
    }

    let next_roi = crop_ref_roi(img, viewport, 1550, 945, 240, 85);
    let next_bright = next_roi
        .pixels()
        .filter(|p| p[0] > 195 && p[1] > 185)
        .count() as f32
        / (next_roi.width() * next_roi.height()).max(1) as f32;
    if next_bright > 0.26 {
        return (GameScreenKind::BattleResultDrops, 3);
    }

    (GameScreenKind::Unknown, 1)
}

/// Fast multi-anchor screen classifier wrapper without OCR.
pub fn classify_screen(img: &RgbaImage, viewport: &ViewportInfo) -> (GameScreenKind, u8) {
    classify_screen_with_ocr(img, viewport, None)
}

fn estimate_wave_number(img: &RgbaImage, viewport: &ViewportInfo) -> u8 {
    // Wave digit sits near (1302, 34) in 1920x1080 space ("1/3", "2/3", "3/3")
    let w_roi = crop_ref_roi(img, viewport, 1292, 22, 26, 32);
    let (w, h) = w_roi.dimensions();
    if w < 6 || h < 8 {
        return 1;
    }
    // Simple vertical column density heuristic to distinguish narrow '1' vs wider '2'/'3'
    let mut left_lit = 0u32;
    let mut mid_lit = 0u32;
    let mut bottom_left_lit = 0u32;
    for y in 0..h {
        for x in 0..w {
            let p = w_roi.get_pixel(x, y);
            if p[0] > 200 && p[1] > 200 && p[2] > 200 {
                if x < w / 3 {
                    left_lit += 1;
                    if y > (h * 2) / 3 {
                        bottom_left_lit += 1;
                    }
                } else if x < (w * 2) / 3 {
                    mid_lit += 1;
                }
            }
        }
    }
    if left_lit * 3 < mid_lit {
        1
    } else if bottom_left_lit > left_lit / 3 {
        2
    } else {
        3
    }
}

/// Count bright gold/rainbow Craft Essence drop borders on the Battle Result Drops screen.
pub fn detect_ce_drop_on_result(img: &RgbaImage, viewport: &ViewportInfo) -> bool {
    let grid_roi = crop_ref_roi(img, viewport, 180, 220, 1380, 560);
    let mut rainbow_sparkle = 0u32;
    for p in grid_roi.pixels() {
        let (h, s, v) = rgb_to_hsv(p[0], p[1], p[2]);
        // Rainbow/gold CE drop frame glow
        if (275.0..=325.0).contains(&h) && s > 0.45 && v > 0.82 {
            rainbow_sparkle += 1;
        }
    }
    let ratio = rainbow_sparkle as f32 / (grid_roi.width() * grid_roi.height()).max(1) as f32;
    ratio > 0.015
}

/// Build visual calibration overlay geometry (in 1920x1080 reference space) for verifying real FGO screenshots.
pub fn build_calibration_overlay(screen: GameScreenKind) -> CalibrationOverlay {
    let mut points = Vec::new();
    let mut rects = Vec::new();

    let mut pt = |label: &str, (x, y): (i32, i32), group: &str| {
        points.push(CalibrationPoint {
            label: label.to_string(),
            x,
            y,
            group: group.to_string(),
        });
    };
    let mut rect = |label: &str, x: u32, y: u32, w: u32, h: u32, group: &str| {
        rects.push(CalibrationRect {
            label: label.to_string(),
            x,
            y,
            w,
            h,
            group: group.to_string(),
        });
    };

    match screen {
        GameScreenKind::BattleReady => {
            pt("Attack", FgoCoords::battle_attack_btn(), "primary");
            pt("Speed", FgoCoords::battle_speed_btn(), "secondary");
            pt("Master", FgoCoords::master_menu_btn(), "secondary");
            for sk in 1..=3 {
                pt(&format!("M{}", sk), FgoCoords::master_skill(sk), "secondary");
            }
            for e in 1..=3 {
                pt(&format!("Enemy {}", e), FgoCoords::enemy_target(e), "secondary");
            }
            for slot in 1..=3 {
                for sk in 1..=3 {
                    pt(
                        &format!("S{}-{}", slot, sk),
                        FgoCoords::servant_skill(slot, sk),
                        "skill",
                    );
                }
            }
            rect("Attack Anchor", 1650, 855, 110, 95, "anchor");
            rect("Wave", 1292, 22, 26, 32, "anchor");
            for (idx, start_x) in [245u32, 720, 1195].into_iter().enumerate() {
                rect(&format!("NP Bar {}", idx + 1), start_x, 996, 165, 8, "np");
            }
        }
        GameScreenKind::BattleCardSelect => {
            for slot in 1..=3 {
                pt(&format!("NP {}", slot), FgoCoords::np_card(slot), "primary");
            }
            let centers = [195u32, 580, 965, 1350, 1730];
            for (i, &cx) in centers.iter().enumerate() {
                let idx = (i + 1) as u8;
                pt(&format!("Card {}", idx), FgoCoords::command_card(idx), "skill");
                rect(
                    &format!("Face {}", idx),
                    cx.saturating_sub(76),
                    620,
                    152,
                    132,
                    "anchor",
                );
                rect(
                    &format!("Color {}", idx),
                    cx.saturating_sub(80),
                    790,
                    160,
                    105,
                    "np",
                );
            }
        }
        GameScreenKind::SupportSelect => {
            for tab in [
                SupportClassTab::All,
                SupportClassTab::Saber,
                SupportClassTab::Archer,
                SupportClassTab::Lancer,
                SupportClassTab::Rider,
                SupportClassTab::Caster,
                SupportClassTab::Assassin,
                SupportClassTab::Berserker,
                SupportClassTab::Extra,
                SupportClassTab::Mix,
            ] {
                pt(&format!("{:?}", tab), FgoCoords::support_class_tab(tab, false), "secondary");
            }
            pt("Refresh", FgoCoords::support_refresh_btn(), "primary");
            for row in 0..3usize {
                let ry = 295 + (row as u32) * 260;
                pt(&format!("Row {}", row + 1), FgoCoords::support_slot_center(row), "primary");
                rect(&format!("Svt {}", row + 1), 125, ry + 8, 210, 165, "anchor");
                rect(&format!("CE {}", row + 1), 125, ry + 145, 200, 78, "np");
                rect(&format!("MLB {}", row + 1), 262, ry + 180, 36, 34, "skill");
            }
        }
        GameScreenKind::ApRefillPopup => {
            pt("SaintQuartz", FgoCoords::apple_option(AppleType::SaintQuartz, ServerRegion::CN), "danger");
            pt("Gold Apple", FgoCoords::apple_option(AppleType::Gold, ServerRegion::CN), "primary");
            pt("Silver Apple", FgoCoords::apple_option(AppleType::Silver, ServerRegion::CN), "primary");
            pt("Bronze Apple", FgoCoords::apple_option(AppleType::Bronze, ServerRegion::CN), "secondary");
            pt("Blue Sapling", FgoCoords::apple_option(AppleType::BlueSapling, ServerRegion::CN), "secondary");
            pt("Confirm", FgoCoords::apple_confirm_btn(), "skill");
        }
        GameScreenKind::PartyConfirm => {
            pt("Start Quest", FgoCoords::party_start_quest_btn(), "primary");
        }
        GameScreenKind::RepeatQuestPopup => {
            pt("Repeat Confirm", FgoCoords::repeat_quest_confirm(), "primary");
        }
        GameScreenKind::NetworkRetryPopup => {
            pt("Retry", FgoCoords::network_retry_btn(), "primary");
        }
        _ => {
            pt("Result Next", FgoCoords::result_tap_next(), "primary");
            pt("Repeat Confirm", FgoCoords::repeat_quest_confirm(), "secondary");
            pt("Start Quest", FgoCoords::party_start_quest_btn(), "secondary");
            pt("Attack", FgoCoords::battle_attack_btn(), "skill");
        }
    }

    CalibrationOverlay {
        screen,
        points,
        rects,
    }
}

#[allow(dead_code)]
pub fn fill_rect(img: &mut RgbaImage, x0: u32, y0: u32, w: u32, h: u32, color: [u8; 4]) {
    let max_x = (x0 + w).min(img.width());
    let max_y = (y0 + h).min(img.height());
    for y in y0.min(img.height())..max_y {
        for x in x0.min(img.width())..max_x {
            img.put_pixel(x, y, Rgba(color));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_ultrawide_notch_viewport_adaptation() {
        // 2400x1080 ultrawide screen with 120px left black notch cutout
        let mut img = RgbaImage::from_pixel(2400, 1080, Rgba([80, 90, 120, 255]));
        fill_rect(&mut img, 0, 0, 120, 1080, [0, 0, 0, 255]);

        let vp = detect_active_viewport(&img, true);
        assert!(vp.is_notch_adapted);
        assert_eq!(vp.active_width, 1920);
        assert_eq!(vp.active_height, 1080);
        assert_eq!(vp.offset_x, 120 + (2280 - 1920) / 2);

        // Center of 1920x1080 (960, 540) maps to center of active viewport
        let (dx, dy) = map_ref_to_device(960, 540, &vp, ScreenRotation::Deg0, false);
        assert_eq!(dx, vp.offset_x as i32 + 960);
        assert_eq!(dy, 540);
    }

    #[test]
    fn test_command_card_color_and_owner_character_selection() {
        let cards = vec![
            DetectedCardInfo {
                index: 1,
                color: CardColor::Quick,
                owner_slot: Some(3),
                owner_servant_id: Some("svt_284".into()),
                is_weak: false,
                is_resist: false,
            },
            DetectedCardInfo {
                index: 2,
                color: CardColor::Arts,
                owner_slot: Some(1),
                owner_servant_id: Some("svt_355".into()),
                is_weak: false,
                is_resist: false,
            },
            DetectedCardInfo {
                index: 3,
                color: CardColor::Buster,
                owner_slot: Some(2),
                owner_servant_id: Some("svt_284".into()),
                is_weak: true,
                is_resist: false,
            },
            DetectedCardInfo {
                index: 4,
                color: CardColor::Buster,
                owner_slot: Some(1),
                owner_servant_id: Some("svt_355".into()),
                is_weak: false,
                is_resist: false,
            },
            DetectedCardInfo {
                index: 5,
                color: CardColor::Arts,
                owner_slot: Some(2),
                owner_servant_id: Some("svt_284".into()),
                is_weak: false,
                is_resist: true,
            },
        ];

        // Prefer Slot 1 (DPS) + BusterFirst (Weak flag is ignored)
        let strat = CardStrategy {
            priority: CardPriorityMode::BusterFirst,
            preferred_slots: vec![1, 2, 3],
            prefer_same_owner_brave_chain: true,
            prefer_weak: false,
            allow_cleanup_turns: true,
            max_cleanup_turns: 3,
        };
        let picked = pick_command_cards(&cards, &strat, 2);
        // Card 4 (Slot 1 Buster) and Card 2 (Slot 1 Arts + Brave Chain) beat Slot 2 Weak Buster
        assert_eq!(picked, vec![4, 2]);
    }

    #[test]
    fn test_mlb_star_detection() {
        let mut non_mlb = RgbaImage::from_pixel(40, 40, Rgba([50, 55, 70, 255]));
        assert!(!detect_mlb_star(&non_mlb));

        // Paint bright emerald-green MLB star
        fill_rect(&mut non_mlb, 10, 10, 20, 20, [95, 240, 120, 255]);
        assert!(detect_mlb_star(&non_mlb));
    }

    #[test]
    fn test_template_matching_ncc() {
        let mut canvas = RgbaImage::from_pixel(200, 150, Rgba([30, 35, 50, 255]));
        fill_rect(&mut canvas, 84, 52, 36, 36, [220, 90, 140, 255]);
        fill_rect(&mut canvas, 92, 60, 20, 20, [250, 230, 90, 255]);

        let tpl = image::imageops::crop_imm(&canvas, 84, 52, 36, 36).to_image();
        let (score, bx, by) = match_template_ncc(&canvas, &tpl);
        assert!(score > 0.92, "Expected high NCC score, got {}", score);
        assert!((bx as i32 - 84).abs() <= 2);
        assert!((by as i32 - 52).abs() <= 2);
    }
}
