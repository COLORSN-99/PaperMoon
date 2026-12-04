use std::collections::HashMap;
use std::time::Duration;

use chrono::Local;
use image::RgbaImage;
use serde::Deserialize;

use crate::models::{
    CardColor, CatalogSyncReport, CraftEssenceRecord, ServantRecord, ServerRegion, SkillBrief,
    SupportConfig, SupportTargetRef,
};
use crate::storage::AppStorage;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasNiceServant {
    #[serde(default)]
    collection_no: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    original_name: String,
    #[serde(default)]
    class_name: String,
    #[serde(default)]
    rarity: u8,
    #[serde(default)]
    skills: Vec<AtlasSkill>,
    #[serde(default)]
    noble_phantasms: Vec<AtlasNp>,
    #[serde(default)]
    extra_assets: Option<AtlasExtraAssets>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasSkill {
    #[serde(default)]
    num: u8,
    #[serde(default)]
    priority: i32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    detail: String,
    #[serde(default)]
    functions: Vec<AtlasFunction>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasFunction {
    #[serde(default)]
    func_target_type: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasNp {
    #[serde(default)]
    card: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasExtraAssets {
    #[serde(default)]
    faces: Option<AtlasFaces>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasFaces {
    #[serde(default)]
    ascension: HashMap<String, String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct AtlasBasicEquip {
    #[serde(default)]
    collection_no: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    original_name: String,
    #[serde(default, rename = "type")]
    equip_type: String,
    #[serde(default)]
    rarity: u8,
    #[serde(default)]
    atk_max: u32,
    #[serde(default)]
    hp_max: u32,
    #[serde(default)]
    face: String,
}

pub fn build_http_client(http_proxy: &str) -> Result<reqwest::Client, String> {
    let mut builder = reqwest::Client::builder()
        .user_agent("PaperMoon/1.0 (+https://github.com/COLORSN-99/PaperMoon)")
        .connect_timeout(Duration::from_secs(12))
        .timeout(Duration::from_secs(60));

    let trimmed = http_proxy.trim();
    if !trimmed.is_empty() {
        let proxy = reqwest::Proxy::all(trimmed)
            .map_err(|e| format!("网络代理地址格式无效 ({}): {}", trimmed, e))?;
        builder = builder.proxy(proxy);
    }

    builder
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))
}

fn map_atlas_card(raw: &str) -> CardColor {
    let lower = raw.trim().to_ascii_lowercase();
    match lower.as_str() {
        "1" | "arts" => CardColor::Arts,
        "2" | "buster" => CardColor::Buster,
        "3" | "quick" => CardColor::Quick,
        _ if lower.contains("arts") => CardColor::Arts,
        _ if lower.contains("quick") => CardColor::Quick,
        _ => CardColor::Buster,
    }
}

fn capitalize_class(raw: &str) -> String {
    let mut chars = raw.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => "Unknown".to_string(),
    }
}

fn detect_skill_choice_count(detail: &str) -> u8 {
    if detail.contains("选择指令卡")
        || detail.contains("カード種別を選択")
        || detail.contains("Arts、Quick、Buster")
        || detail.contains("选择变更")
    {
        3
    } else if detail.contains("选择消耗")
        || detail.contains("选择发动")
        || detail.contains("選択して発動")
    {
        2
    } else {
        0
    }
}

fn extract_skill_briefs(skills: &[AtlasSkill]) -> [SkillBrief; 3] {
    let mut best_per_slot: [Option<&AtlasSkill>; 3] = [None, None, None];
    for sk in skills {
        if !(1..=3).contains(&sk.num) {
            continue;
        }
        let idx = (sk.num - 1) as usize;
        let replace = match best_per_slot[idx] {
            None => true,
            Some(prev) => sk.priority >= prev.priority,
        };
        if replace {
            best_per_slot[idx] = Some(sk);
        }
    }

    std::array::from_fn(|idx| match best_per_slot[idx] {
        Some(sk) => {
            let needs_target = sk
                .functions
                .iter()
                .any(|f| f.func_target_type == "ptOne" || f.func_target_type == "ptOneOther");
            let choice_count = detect_skill_choice_count(&sk.detail);
            let summary: String = sk.detail.chars().take(68).collect();
            SkillBrief {
                name: if sk.name.is_empty() {
                    format!("{}技能", idx + 1)
                } else {
                    sk.name.clone()
                },
                needs_target,
                choice_count,
                summary,
            }
        }
        None => SkillBrief {
            name: format!("{}技能", idx + 1),
            needs_target: false,
            choice_count: 0,
            summary: String::new(),
        },
    })
}

pub fn parse_nice_servants(region: ServerRegion, raw_json: &str) -> Result<Vec<ServantRecord>, String> {
    let raw_list: Vec<AtlasNiceServant> =
        serde_json::from_str(raw_json).map_err(|e| format!("解析 Atlas Academy 从者数据失败: {}", e))?;

    let region_tag = match region {
        ServerRegion::CN => "cn",
        ServerRegion::JP => "jp",
        ServerRegion::TW => "tw",
    };

    let mut out = Vec::with_capacity(raw_list.len());
    for item in raw_list {
        if item.collection_no == 0 || item.rarity == 0 {
            continue;
        }
        let np_color = item
            .noble_phantasms
            .first()
            .map(|n| map_atlas_card(&n.card))
            .unwrap_or(CardColor::Buster);

        let face_url = item
            .extra_assets
            .as_ref()
            .and_then(|e| e.faces.as_ref())
            .and_then(|f| {
                f.ascension
                    .get("1")
                    .or_else(|| f.ascension.values().next())
                    .cloned()
            })
            .unwrap_or_default();

        let name_primary = item.name.trim().to_string();
        let name_orig = if item.original_name.trim().is_empty() {
            name_primary.clone()
        } else {
            item.original_name.trim().to_string()
        };

        let (name_cn, name_jp) = match region {
            ServerRegion::JP => (name_primary.clone(), name_orig),
            ServerRegion::CN | ServerRegion::TW => (name_primary, name_orig),
        };

        out.push(ServantRecord {
            id: format!("svt_{}_{}", region_tag, item.collection_no),
            collection_no: item.collection_no,
            name_cn,
            name_jp,
            aliases: vec![format!("No.{}", item.collection_no)],
            class_name: capitalize_class(&item.class_name),
            rarity: item.rarity,
            np_color,
            np_type: "宝具".to_string(),
            face_url,
            region,
            skills: extract_skill_briefs(&item.skills),
        });
    }
    Ok(out)
}

pub fn parse_basic_equips(
    region: ServerRegion,
    raw_json: &str,
) -> Result<Vec<CraftEssenceRecord>, String> {
    let raw_list: Vec<AtlasBasicEquip> =
        serde_json::from_str(raw_json).map_err(|e| format!("解析 Atlas Academy 礼装数据失败: {}", e))?;

    let region_tag = match region {
        ServerRegion::CN => "cn",
        ServerRegion::JP => "jp",
        ServerRegion::TW => "tw",
    };

    let mut out = Vec::with_capacity(raw_list.len());
    for item in raw_list {
        if item.collection_no == 0 || item.equip_type != "servantEquip" {
            continue;
        }
        let name_primary = item.name.trim().to_string();
        let name_orig = if item.original_name.trim().is_empty() {
            name_primary.clone()
        } else {
            item.original_name.trim().to_string()
        };
        let (name_cn, name_jp) = match region {
            ServerRegion::JP => (name_primary.clone(), name_orig),
            ServerRegion::CN | ServerRegion::TW => (name_primary, name_orig),
        };
        out.push(CraftEssenceRecord {
            id: format!("ce_{}_{}", region_tag, item.collection_no),
            collection_no: item.collection_no,
            name_cn,
            name_jp,
            rarity: item.rarity,
            atk_max: item.atk_max,
            hp_max: item.hp_max,
            effect_summary: format!("{}★ · MAX ATK {} / HP {}", item.rarity, item.atk_max, item.hp_max),
            face_url: item.face,
            region,
        });
    }
    Ok(out)
}

pub async fn sync_region_catalog(
    storage: &AppStorage,
    region: ServerRegion,
    http_proxy: &str,
) -> Result<CatalogSyncReport, String> {
    let api_region = match region {
        ServerRegion::JP => "JP",
        ServerRegion::CN | ServerRegion::TW => "CN",
    };
    let client = build_http_client(http_proxy)?;

    let svt_url = format!(
        "https://api.atlasacademy.io/export/{}/nice_servant.json",
        api_region
    );
    let ce_url = format!(
        "https://api.atlasacademy.io/export/{}/basic_equip.json",
        api_region
    );

    let (svt_resp, ce_resp) = tokio::try_join!(
        async {
            let r = client
                .get(&svt_url)
                .send()
                .await
                .map_err(|e| format!("拉取 {} 从者列表失败: {}", api_region, e))?;
            if !r.status().is_success() {
                return Err(format!("拉取 {} 从者列表返回 HTTP {}", api_region, r.status()));
            }
            r.text()
                .await
                .map_err(|e| format!("读取从者响应失败: {}", e))
        },
        async {
            let r = client
                .get(&ce_url)
                .send()
                .await
                .map_err(|e| format!("拉取 {} 礼装列表失败: {}", api_region, e))?;
            if !r.status().is_success() {
                return Err(format!("拉取 {} 礼装列表返回 HTTP {}", api_region, r.status()));
            }
            r.text()
                .await
                .map_err(|e| format!("读取礼装响应失败: {}", e))
        }
    )?;

    let servants = parse_nice_servants(region, &svt_resp)?;
    let craft_essences = parse_basic_equips(region, &ce_resp)?;

    storage.save_region_servants(region, &servants)?;
    storage.save_region_craft_essences(region, &craft_essences)?;

    Ok(CatalogSyncReport {
        region,
        servants_total: servants.len(),
        craft_essences_total: craft_essences.len(),
        synced_at: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
    })
}

/// Crop the inner safe core (72% center) of an official Atlas Academy face/CE thumbnail
/// so outer class borders, stars, and support-list badges don't skew NCC matching.
pub fn crop_safe_icon_core(img: &RgbaImage) -> RgbaImage {
    let (w, h) = img.dimensions();
    if w < 16 || h < 16 {
        return img.clone();
    }
    let margin_x = (w as f32 * 0.14).round() as u32;
    let margin_y = (h as f32 * 0.14).round() as u32;
    let cw = w.saturating_sub(margin_x * 2).max(1);
    let ch = h.saturating_sub(margin_y * 2).max(1);
    image::imageops::crop_imm(img, margin_x, margin_y, cw, ch).to_image()
}

pub async fn ensure_catalog_icon_rgba(
    storage: &AppStorage,
    cache_key: &str,
    face_url: &str,
    http_proxy: &str,
) -> Option<RgbaImage> {
    if let Some(cached) = storage.load_catalog_icon(cache_key) {
        return Some(crop_safe_icon_core(&cached));
    }
    if face_url.trim().is_empty() {
        return None;
    }
    let client = build_http_client(http_proxy).ok()?;
    let bytes = client.get(face_url).send().await.ok()?.bytes().await.ok()?;
    let img = image::load_from_memory(&bytes).ok()?.to_rgba8();
    let _ = storage.save_catalog_icon(cache_key, &img);
    Some(crop_safe_icon_core(&img))
}

/// Build effective ordered candidate lists from `SupportConfig`, falling back to legacy single IDs.
pub fn effective_servant_candidates(sup: &SupportConfig) -> Vec<SupportTargetRef> {
    if !sup.servant_candidates.is_empty() {
        return sup.servant_candidates.clone();
    }
    if sup.servant_template_id.is_some() || sup.servant_name_hint.is_some() {
        return vec![SupportTargetRef {
            id: sup
                .servant_template_id
                .clone()
                .unwrap_or_else(|| "legacy_svt".to_string()),
            name: sup
                .servant_name_hint
                .clone()
                .unwrap_or_else(|| "指定从者".to_string()),
            catalog_id: None,
            template_id: sup.servant_template_id.clone(),
            face_url: None,
        }];
    }
    Vec::new()
}

pub fn effective_ce_candidates(sup: &SupportConfig) -> Vec<SupportTargetRef> {
    if !sup.ce_candidates.is_empty() {
        return sup.ce_candidates.clone();
    }
    if sup.ce_template_id.is_some() || sup.ce_name_hint.is_some() {
        return vec![SupportTargetRef {
            id: sup
                .ce_template_id
                .clone()
                .unwrap_or_else(|| "legacy_ce".to_string()),
            name: sup
                .ce_name_hint
                .clone()
                .unwrap_or_else(|| "指定礼装".to_string()),
            catalog_id: None,
            template_id: sup.ce_template_id.clone(),
            face_url: None,
        }];
    }
    Vec::new()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_nice_servants_extracts_card_and_skill_targets() {
        let sample = r#"[
          {
            "collectionNo": 284,
            "name": "阿尔托莉雅·卡斯特",
            "originalName": "アルトリア・キャスター",
            "className": "caster",
            "rarity": 5,
            "noblePhantasms": [{"card": "1"}],
            "extraAssets": {"faces": {"ascension": {"1": "https://static.atlasacademy.io/CN/Faces/f_5045000.png"}}},
            "skills": [
              {"num": 1, "priority": 1, "name": "希望的魅力 B", "detail": "己方全体加攻", "functions": [{"funcTargetType": "ptAll"}]},
              {"num": 2, "priority": 1, "name": "湖之加护 A", "detail": "己方单体充能", "functions": [{"funcTargetType": "ptOne"}]},
              {"num": 3, "priority": 1, "name": "选定之剑 EX", "detail": "己方单体蓝魔放", "functions": [{"funcTargetType": "ptOne"}]}
            ]
          }
        ]"#;

        let list = parse_nice_servants(ServerRegion::CN, sample).unwrap();
        assert_eq!(list.len(), 1);
        let castoria = &list[0];
        assert_eq!(castoria.collection_no, 284);
        assert_eq!(castoria.np_color, CardColor::Arts);
        assert_eq!(castoria.class_name, "Caster");
        assert!(!castoria.skills[0].needs_target);
        assert!(castoria.skills[1].needs_target);
        assert!(castoria.skills[2].needs_target);
        assert!(castoria.face_url.contains("f_5045000.png"));
    }

    #[test]
    fn test_parse_basic_equips_filters_servant_equips() {
        let sample = r#"[
          {"id":9400010,"collectionNo":1,"name":"顽强","originalName":"頑強","type":"servantEquip","rarity":1,"atkMax":0,"hpMax":300,"face":"https://static.atlasacademy.io/CN/Faces/f_94000100.png"},
          {"id":9999999,"collectionNo":2,"name":"测试道具","originalName":"test","type":"commandCode","rarity":3,"atkMax":0,"hpMax":0,"face":""}
        ]"#;
        let list = parse_basic_equips(ServerRegion::CN, sample).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].collection_no, 1);
        assert_eq!(list[0].name_cn, "顽强");
        assert_eq!(list[0].hp_max, 300);
    }

    #[test]
    fn test_legacy_support_config_falls_back_to_candidates() {
        let cfg = SupportConfig {
            servant_template_id: Some("tpl_1".into()),
            servant_name_hint: Some("杀狐".into()),
            ce_template_id: Some("tpl_ce".into()),
            ce_name_hint: Some("午茶".into()),
            ..Default::default()
        };
        let svts = effective_servant_candidates(&cfg);
        let ces = effective_ce_candidates(&cfg);
        assert_eq!(svts.len(), 1);
        assert_eq!(svts[0].template_id.as_deref(), Some("tpl_1"));
        assert_eq!(ces.len(), 1);
        assert_eq!(ces[0].template_id.as_deref(), Some("tpl_ce"));
    }
}
