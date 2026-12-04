use std::fs;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};

use base64::Engine;
use chrono::Local;
use image::{DynamicImage, ImageFormat, RgbaImage};

use crate::data::{builtin_servants, default_presets};
use crate::models::{
    AppSettings, BattlePreset, CraftEssenceRecord, ServantRecord, ServerRegion, TemplateCategory,
    TemplateMeta,
};

#[derive(Clone)]
pub struct AppStorage {
    pub root_dir: PathBuf,
}

impl AppStorage {
    pub fn new_default() -> Self {
        Self::new_for_identifier("com.papermoon.app")
    }

    pub fn new_for_identifier(identifier: &str) -> Self {
        let base = Self::resolve_root_for_identifier(identifier);
        Self::with_root(base)
    }

    pub fn resolve_root_for_identifier(identifier: &str) -> PathBuf {
        if let Ok(override_dir) = std::env::var("PAPERMOON_DATA_DIR")
            .or_else(|_| std::env::var("BBCHANNEL_DATA_DIR"))
        {
            let trimmed = override_dir.trim();
            if !trimmed.is_empty() {
                return PathBuf::from(trimmed);
            }
        }
        let dir_name = if identifier.trim().is_empty() {
            "com.papermoon.app"
        } else {
            identifier.trim()
        };
        dirs::data_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join(dir_name)
    }

    pub fn with_root(root_dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(root_dir.join("templates"));
        let _ = fs::create_dir_all(root_dir.join("catalog_icons"));
        let storage = Self { root_dir };
        storage.ensure_seeded();
        storage
    }

    fn settings_path(&self) -> PathBuf {
        self.root_dir.join("settings.json")
    }

    fn presets_path(&self) -> PathBuf {
        self.root_dir.join("presets.json")
    }

    fn templates_index_path(&self) -> PathBuf {
        self.root_dir.join("templates_index.json")
    }

    fn extra_servants_path(&self) -> PathBuf {
        self.root_dir.join("servants_extra.json")
    }

    fn region_tag(region: ServerRegion) -> &'static str {
        match region {
            ServerRegion::JP => "jp",
            ServerRegion::CN | ServerRegion::TW => "cn",
        }
    }

    fn region_servants_path(&self, region: ServerRegion) -> PathBuf {
        self.root_dir
            .join(format!("catalog_servants_{}.json", Self::region_tag(region)))
    }

    fn region_ces_path(&self, region: ServerRegion) -> PathBuf {
        self.root_dir
            .join(format!("catalog_ces_{}.json", Self::region_tag(region)))
    }

    fn catalog_icon_path(&self, key: &str) -> PathBuf {
        let safe: String = key
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .collect();
        self.root_dir
            .join("catalog_icons")
            .join(format!("{}.png", safe))
    }

    fn template_png_path(&self, id: &str) -> PathBuf {
        self.root_dir.join("templates").join(format!("{}.png", id))
    }

    fn ensure_seeded(&self) {
        if !self.settings_path().exists() {
            let _ = self.save_settings(&AppSettings::default());
        }
        if !self.presets_path().exists() {
            let _ = self.save_presets(&default_presets());
        }
        if !self.templates_index_path().exists() {
            let _ = fs::write(self.templates_index_path(), "[]");
        }
    }

    pub fn load_settings(&self) -> AppSettings {
        fs::read_to_string(self.settings_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
        fs::write(self.settings_path(), json).map_err(|e| e.to_string())
    }

    pub fn load_presets(&self) -> Vec<BattlePreset> {
        let mut presets: Vec<BattlePreset> = fs::read_to_string(self.presets_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(default_presets);
        for p in &mut presets {
            p.normalize();
        }
        presets
    }

    pub fn save_presets(&self, presets: &[BattlePreset]) -> Result<(), String> {
        let json = serde_json::to_string_pretty(presets).map_err(|e| e.to_string())?;
        fs::write(self.presets_path(), json).map_err(|e| e.to_string())
    }

    pub fn upsert_preset(&self, mut preset: BattlePreset) -> Result<Vec<BattlePreset>, String> {
        preset.normalize();
        preset.updated_at = Local::now().format("%Y-%m-%d %H:%M:%S").to_string();
        let mut list = self.load_presets();
        if let Some(existing) = list.iter_mut().find(|p| p.id == preset.id) {
            *existing = preset;
        } else {
            list.push(preset);
        }
        self.save_presets(&list)?;
        Ok(list)
    }

    pub fn delete_preset(&self, id: &str) -> Result<Vec<BattlePreset>, String> {
        let mut list = self.load_presets();
        list.retain(|p| p.id != id);
        self.save_presets(&list)?;
        Ok(list)
    }

    pub fn load_templates(&self) -> Vec<TemplateMeta> {
        fs::read_to_string(self.templates_index_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn load_template_image(&self, id: &str) -> Option<RgbaImage> {
        let p = self.template_png_path(id);
        image::open(p).ok().map(|img| img.to_rgba8())
    }

    pub fn save_template_rgba(
        &self,
        name: &str,
        category: TemplateCategory,
        class_name: Option<String>,
        rgba: &RgbaImage,
    ) -> Result<TemplateMeta, String> {
        let id = format!("tpl_{}", Local::now().timestamp_millis());
        let png_path = self.template_png_path(&id);

        let mut png_bytes = Vec::new();
        DynamicImage::ImageRgba8(rgba.clone())
            .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .map_err(|e| format!("编码模板 PNG 失败: {}", e))?;

        fs::write(&png_path, &png_bytes).map_err(|e| format!("保存模板文件失败: {}", e))?;

        let b64 = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
        let meta = TemplateMeta {
            id,
            name: name.trim().to_string(),
            category,
            class_name,
            width: rgba.width(),
            height: rgba.height(),
            preview_base64: format!("data:image/png;base64,{}", b64),
            created_at: Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        };

        let mut list = self.load_templates();
        list.insert(0, meta.clone());
        let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
        fs::write(self.templates_index_path(), json).map_err(|e| e.to_string())?;

        Ok(meta)
    }

    pub fn delete_template(&self, id: &str) -> Result<Vec<TemplateMeta>, String> {
        let _ = fs::remove_file(self.template_png_path(id));
        let mut list = self.load_templates();
        list.retain(|t| t.id != id);
        let json = serde_json::to_string_pretty(&list).map_err(|e| e.to_string())?;
        fs::write(self.templates_index_path(), json).map_err(|e| e.to_string())?;
        Ok(list)
    }

    pub fn load_all_servants(&self) -> Vec<ServantRecord> {
        let settings = self.load_settings();
        self.load_all_servants_for_region(settings.server_region)
    }

    pub fn load_all_servants_for_region(&self, region: ServerRegion) -> Vec<ServantRecord> {
        let mut base = builtin_servants();
        if let Ok(raw) = fs::read_to_string(self.region_servants_path(region)) {
            if let Ok(synced) = serde_json::from_str::<Vec<ServantRecord>>(&raw) {
                for svt in synced {
                    if let Some(existing) = base.iter_mut().find(|b| {
                        (b.collection_no > 0 && b.collection_no == svt.collection_no)
                            || b.id == svt.id
                            || b.name_cn == svt.name_cn
                    }) {
                        if existing.face_url.is_empty() && !svt.face_url.is_empty() {
                            existing.face_url = svt.face_url;
                        }
                        if region == ServerRegion::JP && !svt.name_jp.is_empty() {
                            existing.name_jp = svt.name_jp;
                        }
                    } else {
                        base.push(svt);
                    }
                }
            }
        }
        if let Ok(raw) = fs::read_to_string(self.extra_servants_path()) {
            if let Ok(extra) = serde_json::from_str::<Vec<ServantRecord>>(&raw) {
                for svt in extra {
                    if !base.iter().any(|b| {
                        b.id == svt.id
                            || b.name_cn == svt.name_cn
                            || (b.collection_no > 0 && b.collection_no == svt.collection_no)
                    }) {
                        base.push(svt);
                    }
                }
            }
        }
        base
    }

    pub fn save_region_servants(
        &self,
        region: ServerRegion,
        servants: &[ServantRecord],
    ) -> Result<(), String> {
        let json = serde_json::to_string(servants).map_err(|e| e.to_string())?;
        fs::write(self.region_servants_path(region), json).map_err(|e| e.to_string())
    }

    pub fn load_region_craft_essences(&self, region: ServerRegion) -> Vec<CraftEssenceRecord> {
        fs::read_to_string(self.region_ces_path(region))
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save_region_craft_essences(
        &self,
        region: ServerRegion,
        ces: &[CraftEssenceRecord],
    ) -> Result<(), String> {
        let json = serde_json::to_string(ces).map_err(|e| e.to_string())?;
        fs::write(self.region_ces_path(region), json).map_err(|e| e.to_string())
    }

    pub fn load_catalog_icon(&self, key: &str) -> Option<RgbaImage> {
        image::open(self.catalog_icon_path(key))
            .ok()
            .map(|img| img.to_rgba8())
    }

    pub fn save_catalog_icon(&self, key: &str, rgba: &RgbaImage) -> Result<(), String> {
        let mut bytes = Vec::new();
        DynamicImage::ImageRgba8(rgba.clone())
            .write_to(&mut Cursor::new(&mut bytes), ImageFormat::Png)
            .map_err(|e| e.to_string())?;
        fs::write(self.catalog_icon_path(key), bytes).map_err(|e| e.to_string())
    }

    pub fn merge_extra_servants(&self, incoming: Vec<ServantRecord>) -> Result<usize, String> {
        let mut current: Vec<ServantRecord> = fs::read_to_string(self.extra_servants_path())
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        let builtin = builtin_servants();
        let mut added = 0usize;
        for svt in incoming {
            let exists = builtin
                .iter()
                .chain(current.iter())
                .any(|x| x.id == svt.id || x.name_cn == svt.name_cn);
            if !exists {
                current.push(svt);
                added += 1;
            }
        }
        let json = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
        fs::write(self.extra_servants_path(), json).map_err(|e| e.to_string())?;
        Ok(added)
    }

    /// Export presets + templates into a single BBchannel `.zip` bundle (base64 encoded for WebView download).
    pub fn export_bundle_zip_base64(&self) -> Result<String, String> {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buf);
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);

            if let Ok(presets_raw) = fs::read(self.presets_path()) {
                zip.start_file("presets.json", options)
                    .map_err(|e| e.to_string())?;
                zip.write_all(&presets_raw).map_err(|e| e.to_string())?;
            }
            if let Ok(tpl_raw) = fs::read(self.templates_index_path()) {
                zip.start_file("templates_index.json", options)
                    .map_err(|e| e.to_string())?;
                zip.write_all(&tpl_raw).map_err(|e| e.to_string())?;
            }
            for tpl in self.load_templates() {
                let p = self.template_png_path(&tpl.id);
                if let Ok(bytes) = fs::read(&p) {
                    zip.start_file(format!("templates/{}.png", tpl.id), options)
                        .map_err(|e| e.to_string())?;
                    zip.write_all(&bytes).map_err(|e| e.to_string())?;
                }
            }
            zip.finish().map_err(|e| e.to_string())?;
        }
        Ok(base64::engine::general_purpose::STANDARD.encode(buf.into_inner()))
    }

    /// Import a BBchannel `.zip` patch/template bundle (matching BBchannel's 补丁压缩包不解压直接安装 workflow).
    pub fn import_bundle_zip_bytes(&self, zip_bytes: &[u8]) -> Result<String, String> {
        let reader = Cursor::new(zip_bytes);
        let mut archive =
            zip::ZipArchive::new(reader).map_err(|e| format!("无法解析更新包 ZIP: {}", e))?;

        let mut imported_presets = 0usize;
        let mut imported_templates = 0usize;

        for i in 0..archive.len() {
            let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
            let name = file.name().to_string();
            if file.is_dir() {
                continue;
            }
            let mut contents = Vec::new();
            file.read_to_end(&mut contents).map_err(|e| e.to_string())?;

            if name.ends_with("presets.json") {
                if let Ok(incoming) = serde_json::from_slice::<Vec<BattlePreset>>(&contents) {
                    let mut current = self.load_presets();
                    for preset in incoming {
                        if let Some(ex) = current.iter_mut().find(|p| p.id == preset.id) {
                            *ex = preset;
                        } else {
                            current.push(preset);
                        }
                        imported_presets += 1;
                    }
                    self.save_presets(&current)?;
                }
            } else if name.ends_with("templates_index.json") {
                if let Ok(incoming) = serde_json::from_slice::<Vec<TemplateMeta>>(&contents) {
                    let mut current = self.load_templates();
                    for tpl in incoming {
                        if !current.iter().any(|t| t.id == tpl.id) {
                            current.push(tpl);
                            imported_templates += 1;
                        }
                    }
                    let json = serde_json::to_string_pretty(&current).map_err(|e| e.to_string())?;
                    fs::write(self.templates_index_path(), json).map_err(|e| e.to_string())?;
                }
            } else if name.contains("templates/") && name.ends_with(".png") {
                if let Some(fname) = Path::new(&name).file_name() {
                    let dest = self.root_dir.join("templates").join(fname);
                    let _ = fs::write(dest, &contents);
                }
            }
        }

        Ok(format!(
            "补丁/配置包导入成功：合并预设 {} 组，新增识图模板 {} 个",
            imported_presets, imported_templates
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use image::Rgba;

    #[test]
    fn test_storage_templates_and_patch_zip_roundtrip() {
        let tmp_src = std::env::temp_dir().join(format!("bbc_test_src_{}", std::process::id()));
        let tmp_dst = std::env::temp_dir().join(format!("bbc_test_dst_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp_src);
        let _ = fs::remove_dir_all(&tmp_dst);

        let store_a = AppStorage::with_root(tmp_src.clone());
        assert_eq!(store_a.load_presets().len(), 3);

        let dummy_ce = RgbaImage::from_pixel(64, 32, Rgba([220, 160, 50, 255]));
        let saved_tpl = store_a
            .save_template_rgba("满破活动礼装测试", TemplateCategory::CraftEssence, None, &dummy_ce)
            .expect("save template");
        assert_eq!(saved_tpl.width, 64);
        assert_eq!(store_a.load_templates().len(), 1);

        let zip_b64 = store_a.export_bundle_zip_base64().expect("export zip");
        let zip_bytes = base64::engine::general_purpose::STANDARD
            .decode(zip_b64)
            .expect("decode zip b64");

        let store_b = AppStorage::with_root(tmp_dst.clone());
        let msg = store_b
            .import_bundle_zip_bytes(&zip_bytes)
            .expect("import zip");
        assert!(msg.contains("新增识图模板 1 个"));
        assert_eq!(store_b.load_templates().len(), 1);
        assert!(store_b.load_template_image(&saved_tpl.id).is_some());

        let _ = fs::remove_dir_all(&tmp_src);
        let _ = fs::remove_dir_all(&tmp_dst);
    }

    #[test]
    fn test_resolve_root_isolates_dev_and_release_identifiers() {
        let release_root = AppStorage::resolve_root_for_identifier("com.papermoon.app");
        let dev_root = AppStorage::resolve_root_for_identifier("com.papermoon.app.dev");
        assert_ne!(release_root, dev_root);
        assert!(release_root.ends_with("com.papermoon.app"));
        assert!(dev_root.ends_with("com.papermoon.app.dev"));
    }
}
