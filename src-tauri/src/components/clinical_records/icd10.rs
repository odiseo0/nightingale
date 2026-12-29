//! Búsqueda offline instantánea sobre el catálogo canónico CIE-10 ambulatorio
//! (DGIS CAT_DIAGNOSTICOS 2024.04.16, 14,485 entradas). Normaliza CRLF -> LF
//! antes de verificar SHA-256 para evitar falsos fallos por `core.autocrlf`.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use sha2::{Digest, Sha256};
use std::sync::OnceLock;

pub const ICD10_DATASET_SHA256_LF: &str =
    "f8fe760f6f1e73029527832fee73b1f24162d6f48841d19485545efc4669da33";
pub const ICD10_EXPECTED_ENTRY_COUNT: usize = 14_485;

const RAW_DATASET: &str = include_str!("icd10_dataset.json");

#[derive(Debug, Clone, Deserialize)]
struct RawSource {
    name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawDataset {
    catalog_version: String,
    source: RawSource,
    entries: Vec<RawEntry>,
}

#[derive(Debug, Clone, Deserialize)]
struct RawEntry {
    code: String,
    display: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Icd10Entry {
    pub code: String,
    pub display: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Icd10SearchResult {
    pub catalog_version: String,
    pub source: String,
    pub entries: Vec<Icd10Entry>,
}

struct IndexedEntry {
    code: String,
    display: String,
    code_norm: String,
    code_compact: String,
    display_norm: String,
}

struct Icd10Index {
    catalog_version: String,
    source: String,
    entries: Vec<IndexedEntry>,
    by_code: HashMap<String, usize>,
    by_code_compact: HashMap<String, usize>,
}

static INDEX: OnceLock<Icd10Index> = OnceLock::new();

pub fn normalize_search_text(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        if ('\u{0300}'..='\u{036f}').contains(&ch) {
            continue;
        }
        for lower in ch.to_lowercase() {
            let folded = match lower {
                'á' | 'à' | 'â' | 'ä' | 'ã' => 'a',
                'é' | 'è' | 'ê' | 'ë' => 'e',
                'í' | 'ì' | 'î' | 'ï' => 'i',
                'ó' | 'ò' | 'ô' | 'ö' | 'õ' => 'o',
                'ú' | 'ù' | 'û' | 'ü' => 'u',
                'ñ' => 'n',
                'ç' => 'c',
                other => other,
            };
            out.push(folded);
        }
    }
    out
}

pub fn dataset_sha256_lf() -> String {
    let normalized = RAW_DATASET.replace("\r\n", "\n");
    format!("{:x}", Sha256::digest(normalized.as_bytes()))
}

fn index() -> &'static Icd10Index {
    INDEX.get_or_init(|| {
        let normalized = RAW_DATASET.replace("\r\n", "\n");
        let digest = format!("{:x}", Sha256::digest(normalized.as_bytes()));
        assert_eq!(
            digest, ICD10_DATASET_SHA256_LF,
            "SHA-256 mismatch en icd10_dataset.json embebido"
        );
        let raw: RawDataset =
            serde_json::from_str(&normalized).expect("icd10_dataset.json inválido");
        let mut entries = Vec::with_capacity(raw.entries.len());
        let mut by_code = HashMap::with_capacity(raw.entries.len());
        let mut by_code_compact = HashMap::with_capacity(raw.entries.len());
        for (idx, e) in raw.entries.into_iter().enumerate() {
            let code_norm = e.code.trim().to_ascii_lowercase();
            let code_compact = code_norm.replace('.', "");
            let code_upper = e.code.trim().to_ascii_uppercase();
            let compact_upper = code_upper.replace('.', "");
            by_code.insert(code_upper, idx);
            by_code_compact.entry(compact_upper).or_insert(idx);
            entries.push(IndexedEntry {
                code_norm,
                code_compact,
                display_norm: normalize_search_text(&e.display),
                code: e.code,
                display: e.display,
            });
        }
        Icd10Index {
            catalog_version: raw.catalog_version,
            source: raw.source.name,
            entries,
            by_code,
            by_code_compact,
        }
    })
}

pub fn lookup_icd10_code(code: &str) -> Option<Icd10Entry> {
    let idx = index();
    let key = code.trim().to_ascii_uppercase();
    let pos = idx
        .by_code
        .get(&key)
        .or_else(|| {
            let compact = key.replace('.', "");
            idx.by_code_compact.get(&compact)
        })?;
    let entry = idx.entries.get(*pos)?;
    Some(Icd10Entry {
        code: entry.code.clone(),
        display: entry.display.clone(),
    })
}

pub fn catalog_entry_count() -> usize {
    index().entries.len()
}

pub fn search_icd10(query: &str, limit: usize) -> Icd10SearchResult {
    let idx = index();
    let max_items = limit.clamp(1, 50);
    let q_norm = normalize_search_text(query.trim());
    if q_norm.is_empty() || !q_norm.chars().any(char::is_alphanumeric) {
        return Icd10SearchResult {
            catalog_version: idx.catalog_version.clone(),
            source: idx.source.clone(),
            entries: Vec::new(),
        };
    }

    let q_compact = q_norm.replace('.', "");
    let tokens: Vec<&str> = q_norm
        .split_whitespace()
        .filter(|tok| tok.chars().any(char::is_alphanumeric))
        .collect();
    let mut scored: Vec<(u8, usize, &IndexedEntry)> = Vec::new();

    for (pos, entry) in idx.entries.iter().enumerate() {
        let rank = if entry.code_norm == q_norm || (!q_compact.is_empty() && entry.code_compact == q_compact) {
            Some(0u8)
        } else if entry.code_norm.starts_with(&q_norm)
            || (!q_compact.is_empty() && !q_norm.contains(' ') && entry.code_compact.starts_with(&q_compact))
        {
            Some(1u8)
        } else if !tokens.is_empty()
            && tokens.iter().all(|tok| {
                let tok_compact = tok.replace('.', "");
                entry.code_norm.contains(tok)
                    || (!tok_compact.is_empty() && entry.code_compact.contains(&tok_compact))
                    || entry.display_norm.contains(tok)
            })
        {
            if entry.display_norm.starts_with(&q_norm) {
                Some(2u8)
            } else if entry
                .display_norm
                .split(|c: char| !c.is_alphanumeric())
                .any(|word| word.starts_with(tokens[0]))
            {
                Some(3u8)
            } else {
                Some(4u8)
            }
        } else {
            None
        };

        if let Some(r) = rank {
            scored.push((r, pos, entry));
        }
    }

    scored.sort_by_key(|(rank, pos, entry)| (*rank, entry.code.len(), *pos));
    let entries = scored
        .into_iter()
        .take(max_items)
        .map(|(_, _, entry)| Icd10Entry {
            code: entry.code.clone(),
            display: entry.display.clone(),
        })
        .collect();

    Icd10SearchResult {
        catalog_version: idx.catalog_version.clone(),
        source: idx.source.clone(),
        entries,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn icd10_embedded_dataset_matches_canonical_sha256_and_count() {
        assert_eq!(dataset_sha256_lf(), ICD10_DATASET_SHA256_LF);
        assert_eq!(catalog_entry_count(), ICD10_EXPECTED_ENTRY_COUNT);
    }

    #[test]
    fn icd10_search_matches_codes_and_spanish_terms_under_50ms() {
        // Warm index first (OnceLock initialized once per process).
        let _ = search_icd10("I10", 5);

        let start = Instant::now();
        let i10 = search_icd10("I10", 10);
        let elapsed_i10 = start.elapsed();
        assert!(elapsed_i10.as_millis() < 50, "I10 took {elapsed_i10:?}");
        assert_eq!(i10.entries.first().map(|e| e.code.as_str()), Some("I10"));

        let start = Instant::now();
        let htn = search_icd10("hipertension", 15);
        let elapsed_htn = start.elapsed();
        assert!(elapsed_htn.as_millis() < 50, "hipertension took {elapsed_htn:?}");
        assert!(!htn.entries.is_empty());
        assert!(htn.entries.iter().any(|e| e.code == "I10"));

        let start = Instant::now();
        let far = search_icd10("faringitis", 15);
        let elapsed_far = start.elapsed();
        assert!(elapsed_far.as_millis() < 50, "faringitis took {elapsed_far:?}");
        assert!(far.entries.iter().any(|e| e.code.starts_with("J02")));

        let colera = search_icd10("colera", 10);
        assert!(colera.entries.iter().any(|e| e.code == "A00"));

        // Diacritics and dot-less code normalization.
        let htn_accent = search_icd10("hipertensión", 15);
        assert!(htn_accent.entries.iter().any(|e| e.code == "I10"));

        let j029 = search_icd10("J029", 10);
        assert_eq!(j029.entries.first().map(|e| e.code.as_str()), Some("J02.9"));

        assert_eq!(lookup_icd10_code(" i10 ").map(|e| e.code), Some("I10".to_owned()));
        assert_eq!(lookup_icd10_code("j029").map(|e| e.code), Some("J02.9".to_owned()));
        assert!(lookup_icd10_code("ZZ9.9").is_none());

        assert!(search_icd10(".", 10).entries.is_empty());
        assert!(search_icd10("...", 10).entries.is_empty());
        assert!(search_icd10("-", 10).entries.is_empty());
        assert_eq!(search_icd10("I10 .", 10).entries.first().map(|e| e.code.as_str()), Some("I10"));
    }
}
