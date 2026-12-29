//! Formateo y sanitización CSV en paridad 1:1 con
//! `nightingale-api/src/api/patients/domain/exports.py`.
pub const CSV_FORMULA_PREFIXES: &[char] = &['=', '+', '-', '@', '\t', '\r', '\n'];

pub const PATIENTS_CSV_HEADERS: [&str; 13] = [
    "patient_id",
    "medical_record_number",
    "full_name",
    "birth_date",
    "phone_code",
    "phone",
    "home_address",
    "status",
    "completion_status",
    "identification_basis",
    "identifiers",
    "created_at",
    "updated_at",
];

/// Neutraliza la inyección de fórmulas en hojas de cálculo prefijando con `'`
/// cuando el primer carácter (o el primero tras espacios ASCII iniciales) es peligroso.
pub fn sanitize_csv_cell(value: Option<&str>) -> String {
    let Some(text) = value else {
        return String::new();
    };
    if text.is_empty() {
        return String::new();
    }
    let first = text.chars().next();
    let stripped_first = text.trim_start_matches(' ').chars().next();
    if first.is_some_and(|ch| CSV_FORMULA_PREFIXES.contains(&ch))
        || stripped_first.is_some_and(|ch| CSV_FORMULA_PREFIXES.contains(&ch))
    {
        return format!("'{text}");
    }
    text.to_owned()
}

fn escape_csv_field(field: &str) -> String {
    if field.contains([',', '"', '\r', '\n']) {
        format!("\"{}\"", field.replace('"', "\"\""))
    } else {
        field.to_owned()
    }
}

pub fn format_csv_rows(rows: &[Vec<String>]) -> String {
    let mut out = String::new();
    for row in rows {
        let line = row
            .iter()
            .map(|cell| escape_csv_field(&sanitize_csv_cell(Some(cell.as_str()))))
            .collect::<Vec<_>>()
            .join(",");
        out.push_str(&line);
        out.push_str("\r\n");
    }
    out
}

pub fn count_csv_data_rows(csv_text: &str) -> usize {
    let mut rows = 0usize;
    let mut in_quotes = false;
    let mut has_content = false;
    let mut chars = csv_text.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            '"' => {
                has_content = true;
                if in_quotes && chars.peek() == Some(&'"') {
                    chars.next();
                } else {
                    in_quotes = !in_quotes;
                }
            }
            '\r' | '\n' if !in_quotes => {
                if ch == '\r' && chars.peek() == Some(&'\n') {
                    chars.next();
                }
                if has_content {
                    rows += 1;
                    has_content = false;
                }
            }
            _ => {
                has_content = true;
            }
        }
    }
    if has_content {
        rows += 1;
    }
    rows.saturating_sub(1)
}
