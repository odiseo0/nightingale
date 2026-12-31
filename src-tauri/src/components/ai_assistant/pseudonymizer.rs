//! Two-layer PII pseudonymizer & best-effort free-text scrubber (`Voice & AI Spec §2.5`).
//! Never leaves raw direct patient identifiers in structured LLM context, and
//! scrubs known patient/contact names, Venezuelan/LATAM IDs, phone numbers, and emails.

use std::collections::BTreeSet;

#[derive(Debug, Clone, Default)]
pub struct PatientIdentityHints {
    pub full_name: Option<String>,
    pub contact_names: Vec<String>,
    pub document_numbers: Vec<String>,
    pub phones: Vec<String>,
    pub emails: Vec<String>,
    pub address: Option<String>,
}

#[derive(Debug)]
pub struct Pseudonymizer {
    patient_tokens: Vec<String>,
    contact_tokens: Vec<String>,
    exact_docs: Vec<String>,
    exact_phones: Vec<String>,
    exact_emails: Vec<String>,
    address: Option<String>,
    pub pseudonymized_fields: usize,
    pub redacted_spans: usize,
}

impl Pseudonymizer {
    pub fn new(hints: &PatientIdentityHints) -> Self {
        let mut p_tokens = BTreeSet::new();
        if let Some(name) = hints.full_name.as_deref() {
            let trimmed = name.trim();
            if trimmed.chars().count() >= 3 {
                p_tokens.insert(trimmed.to_owned());
            }
            for part in trimmed.split_whitespace() {
                if part.chars().count() >= 3 {
                    p_tokens.insert(part.to_owned());
                }
            }
        }
        let mut patient_tokens: Vec<String> = p_tokens.into_iter().collect();
        patient_tokens.sort_by_key(|s| std::cmp::Reverse(s.len()));

        let mut c_tokens = BTreeSet::new();
        for cname in &hints.contact_names {
            let trimmed = cname.trim();
            if trimmed.chars().count() >= 3 {
                c_tokens.insert(trimmed.to_owned());
            }
            for part in trimmed.split_whitespace() {
                if part.chars().count() >= 3 {
                    c_tokens.insert(part.to_owned());
                }
            }
        }
        let mut contact_tokens: Vec<String> = c_tokens.into_iter().collect();
        contact_tokens.sort_by_key(|s| std::cmp::Reverse(s.len()));

        let mut exact_docs: Vec<String> = hints
            .document_numbers
            .iter()
            .map(|d| d.trim().to_owned())
            .filter(|d| d.chars().count() >= 5)
            .collect();
        exact_docs.sort_by_key(|s| std::cmp::Reverse(s.len()));

        let mut exact_phones: Vec<String> = hints
            .phones
            .iter()
            .map(|p| p.trim().to_owned())
            .filter(|p| p.chars().filter(|c| c.is_ascii_digit()).count() >= 7)
            .collect();
        exact_phones.sort_by_key(|s| std::cmp::Reverse(s.len()));

        let exact_emails: Vec<String> = hints
            .emails
            .iter()
            .map(|e| e.trim().to_owned())
            .filter(|e| e.contains('@'))
            .collect();

        let pseudonymized_fields = usize::from(hints.full_name.is_some())
            + hints.contact_names.len()
            + hints.document_numbers.len()
            + hints.phones.len()
            + hints.emails.len()
            + usize::from(hints.address.as_ref().is_some_and(|a| !a.trim().is_empty()));

        Self {
            patient_tokens,
            contact_tokens,
            exact_docs,
            exact_phones,
            exact_emails,
            address: hints
                .address
                .as_deref()
                .map(str::trim)
                .filter(|a| a.len() >= 6)
                .map(str::to_owned),
            pseudonymized_fields,
            redacted_spans: 0,
        }
    }

    pub fn scrub_text(&mut self, input: &str) -> String {
        if input.trim().is_empty() {
            return input.to_owned();
        }
        let mut out = input.to_owned();

        // 1. Exact known structured PII tokens
        for doc in &self.exact_docs {
            let (next, count) = replace_case_insensitive(&out, doc, "[DOC_REDACTADO]", false);
            out = next;
            self.redacted_spans += count;
        }
        for phone in &self.exact_phones {
            let (next, count) = replace_case_insensitive(&out, phone, "[TEL_REDACTADO]", false);
            out = next;
            self.redacted_spans += count;
        }
        for email in &self.exact_emails {
            let (next, count) = replace_case_insensitive(&out, email, "[EMAIL_REDACTADO]", false);
            out = next;
            self.redacted_spans += count;
        }
        if let Some(addr) = self.address.as_deref() {
            let (next, count) = replace_case_insensitive(&out, addr, "[DIR_REDACTADA]", false);
            out = next;
            self.redacted_spans += count;
        }
        for token in &self.patient_tokens {
            let (next, count) = replace_case_insensitive(&out, token, "[PACIENTE_ACTUAL]", true);
            out = next;
            self.redacted_spans += count;
        }
        for token in &self.contact_tokens {
            let (next, count) = replace_case_insensitive(&out, token, "[CONTACTO]", true);
            out = next;
            self.redacted_spans += count;
        }

        // 2. Pattern-based best-effort scrubbing for free-text emails, VE/LATAM IDs, and phones
        let (next_email, email_hits) = scrub_emails(&out);
        out = next_email;
        self.redacted_spans += email_hits;

        let (next_id, id_hits) = scrub_id_patterns(&out);
        out = next_id;
        self.redacted_spans += id_hits;

        let (next_phone, phone_hits) = scrub_phone_patterns(&out);
        out = next_phone;
        self.redacted_spans += phone_hits;

        out
    }
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn replace_case_insensitive(
    haystack: &str,
    needle: &str,
    replacement: &str,
    word_boundary: bool,
) -> (String, usize) {
    if needle.is_empty() {
        return (haystack.to_owned(), 0);
    }
    let hay_chars: Vec<(usize, char)> = haystack.char_indices().collect();
    let needle_folded: Vec<char> = super::domain::fold_spanish_ascii(needle).chars().collect();
    if needle_folded.is_empty() || hay_chars.len() < needle_folded.len() {
        return (haystack.to_owned(), 0);
    }

    let mut out = String::with_capacity(haystack.len());
    let mut last_byte = 0usize;
    let mut i = 0usize;
    let mut count = 0usize;

    while i + needle_folded.len() <= hay_chars.len() {
        let matched = (0..needle_folded.len())
            .all(|j| super::domain::fold_spanish_char(hay_chars[i + j].1) == needle_folded[j]);
        if matched {
            let boundary_ok = if word_boundary {
                let left_ok = i == 0 || !is_word_char(hay_chars[i - 1].1);
                let right_idx = i + needle_folded.len();
                let right_ok =
                    right_idx == hay_chars.len() || !is_word_char(hay_chars[right_idx].1);
                left_ok && right_ok
            } else {
                true
            };
            if boundary_ok {
                let start_byte = hay_chars[i].0;
                let end_idx = i + needle_folded.len();
                let end_byte = if end_idx < hay_chars.len() {
                    hay_chars[end_idx].0
                } else {
                    haystack.len()
                };
                out.push_str(&haystack[last_byte..start_byte]);
                out.push_str(replacement);
                last_byte = end_byte;
                i = end_idx;
                count += 1;
                continue;
            }
        }
        i += 1;
    }

    if count == 0 {
        return (haystack.to_owned(), 0);
    }
    out.push_str(&haystack[last_byte..]);
    (out, count)
}

fn scrub_emails(text: &str) -> (String, usize) {
    let mut out = String::with_capacity(text.len());
    let mut hits = 0usize;
    let mut last_emitted = 0usize;
    let mut idx = 0usize;
    let bytes = text.as_bytes();

    while idx < bytes.len() {
        if bytes[idx] == b'@' {
            let mut left = idx;
            while left > last_emitted
                && (bytes[left - 1].is_ascii_alphanumeric()
                    || matches!(bytes[left - 1], b'.' | b'_' | b'-' | b'+'))
            {
                left -= 1;
            }
            let mut right = idx + 1;
            let mut has_dot = false;
            while right < bytes.len()
                && (bytes[right].is_ascii_alphanumeric()
                    || matches!(bytes[right], b'.' | b'-'))
            {
                if bytes[right] == b'.' {
                    has_dot = true;
                }
                right += 1;
            }
            if left < idx && right > idx + 3 && has_dot {
                out.push_str(&text[last_emitted..left]);
                out.push_str("[EMAIL_REDACTADO]");
                last_emitted = right;
                idx = right;
                hits += 1;
                continue;
            }
        }
        idx += 1;
    }
    if hits == 0 {
        return (text.to_owned(), 0);
    }
    out.push_str(&text[last_emitted..]);
    (out, hits)
}

fn scrub_id_patterns(text: &str) -> (String, usize) {
    // Matches VE/LATAM document patterns: V-12.345.678, E-12345678, J-12345678-9, CI 12.345.678
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0usize;
    let mut hits = 0usize;

    while i < bytes.len() {
        let prev_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        if prev_ok {
            let mut cursor = i;
            let prefix_matched = if i + 2 <= bytes.len()
                && matches!(bytes[i], b'V' | b'v' | b'E' | b'e' | b'J' | b'j' | b'P' | b'p')
                && matches!(bytes[i + 1], b'-' | b' ')
            {
                cursor = i + 2;
                true
            } else if i + 3 <= bytes.len()
                && bytes[i..i + 2].eq_ignore_ascii_case(b"CI")
                && matches!(bytes[i + 2], b'-' | b' ' | b':')
            {
                cursor = i + 3;
                while cursor < bytes.len() && bytes[cursor] == b' ' {
                    cursor += 1;
                }
                true
            } else {
                false
            };

            if prefix_matched && cursor < bytes.len() && bytes[cursor].is_ascii_digit() {
                let mut digits = 0usize;
                let mut end = cursor;
                while end < bytes.len()
                    && (bytes[end].is_ascii_digit() || matches!(bytes[end], b'.' | b'-'))
                {
                    if bytes[end].is_ascii_digit() {
                        digits += 1;
                    }
                    end += 1;
                }
                let next_ok = end == bytes.len() || !bytes[end].is_ascii_alphanumeric();
                if digits >= 6 && next_ok {
                    out.push_str("[DOC_REDACTADO]");
                    i = end;
                    hits += 1;
                    continue;
                }
            }
        }
        let ch = text[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    (out, hits)
}

fn scrub_phone_patterns(text: &str) -> (String, usize) {
    // Matches +58 412-1234567, 0412-1234567, 04141234567, 0212-5551234, etc.
    let bytes = text.as_bytes();
    let mut out = String::with_capacity(text.len());
    let mut i = 0usize;
    let mut hits = 0usize;

    while i < bytes.len() {
        let prev_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
        let starts_phone = prev_ok
            && ((bytes[i] == b'+'
                && i + 1 < bytes.len()
                && bytes[i + 1].is_ascii_digit())
                || (i + 3 < bytes.len()
                    && bytes[i] == b'0'
                    && matches!(bytes[i + 1], b'4' | b'2')
                    && bytes[i + 2].is_ascii_digit()
                    && bytes[i + 3].is_ascii_digit()));
        if starts_phone {
            let mut end = i + 1;
            let mut digits = usize::from(bytes[i].is_ascii_digit());
            while end < bytes.len()
                && (bytes[end].is_ascii_digit()
                    || matches!(bytes[end], b' ' | b'-' | b'(' | b')'))
            {
                if bytes[end].is_ascii_digit() {
                    digits += 1;
                }
                end += 1;
            }
            while end > i && matches!(bytes[end - 1], b' ' | b'-' | b'(' | b')') {
                end -= 1;
            }
            let next_ok = end == bytes.len() || !bytes[end].is_ascii_alphanumeric();
            if (9..=15).contains(&digits) && next_ok {
                out.push_str("[TEL_REDACTADO]");
                i = end;
                hits += 1;
                continue;
            }
        }
        let ch = text[i..].chars().next().unwrap_or('\0');
        out.push(ch);
        i += ch.len_utf8();
    }
    (out, hits)
}
