use super::super::adapters::online::ClinicalDocumentOnlinePort;
use super::super::domain::{
    ClinicalDocumentArtifact, ClinicalDocumentError, ClinicalDocumentPage, CopyKind,
    DischargeBundleItem, DocumentGrant, DocumentGrantAction, DocumentGrantIssued, DocumentType,
    DownloadedDocumentArtifact, Result, validate_uuid_v7,
};
use super::queries::require_read;
use crate::components::identity::domain::{AccessRole, AccessStatus, AccountAccess};
use crate::shared_kernel::IdGenerator;
use crate::shared_kernel::id::OperationId;
use lopdf::{Dictionary, Document, Object, ObjectId, dictionary};
use std::collections::{BTreeMap, HashSet};
use std::path::PathBuf;

const MAX_DISCHARGE_BUNDLE_ITEMS: usize = 25;
const MAX_DISCHARGE_BUNDLE_INPUT_BYTES: usize = 50 * 1024 * 1024;
const MAX_DISCHARGE_BUNDLE_PAGES: usize = 200;

pub fn ensure_grantable_document(document_type: DocumentType) -> Result<()> {
    match document_type {
        DocumentType::Prescription | DocumentType::DiagnosticOrder => Ok(()),
        DocumentType::InformedConsent => Err(ClinicalDocumentError::validation(
            "los consentimientos informados son privados y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::VaccinationCertificate => Err(ClinicalDocumentError::validation(
            "los certificados de vacunación son privados y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::ParentGuidance => Err(ClinicalDocumentError::validation(
            "las guías para padres son privadas y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::MedicalLeave => Err(ClinicalDocumentError::validation(
            "los reposos médicos son privados y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::MedicalCertificate => Err(ClinicalDocumentError::validation(
            "las constancias médicas son privadas y no pueden compartirse en el Portal del Paciente",
        )),
        DocumentType::SpecialistReferral => Err(ClinicalDocumentError::validation(
            "las referencias a especialista son privadas y no pueden compartirse en el Portal del Paciente",
        )),
    }
}

pub(crate) fn require_owner_grant_access(access: &AccountAccess) -> Result<()> {
    if access.status == AccessStatus::Active && access.role == AccessRole::Owner {
        Ok(())
    } else {
        Err(ClinicalDocumentError::permission_denied(
            "la gestión de accesos temporales requiere permiso de propietario",
        ))
    }
}

pub async fn download_document_artifact(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    copy_kind: CopyKind,
) -> Result<DownloadedDocumentArtifact> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.download_artifact(&document_id, copy_kind).await
}

pub async fn retry_document_artifact(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    copy_kind: CopyKind,
) -> Result<ClinicalDocumentArtifact> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.retry_artifact(&document_id, copy_kind).await
}

pub async fn create_document_grant(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
    actions: &[DocumentGrantAction],
    operation_id: Option<OperationId>,
    ids: &impl IdGenerator,
) -> Result<DocumentGrantIssued> {
    require_owner_grant_access(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    let mut unique_actions = Vec::new();
    for action in actions {
        if !unique_actions.contains(action) {
            unique_actions.push(*action);
        }
    }
    if unique_actions.is_empty() {
        return Err(ClinicalDocumentError::validation(
            "seleccione al menos un permiso para el enlace del paciente",
        ));
    }

    let fresh = remote.refresh_access().await?;
    require_owner_grant_access(&fresh)?;
    if fresh.context.account_id != access.context.account_id
        || fresh.context.user_id != access.context.user_id
        || fresh.context.device_id != access.context.device_id
    {
        return Err(ClinicalDocumentError::permission_denied(
            "el acceso remoto no coincide con la sesión",
        ));
    }

    let op_id = match operation_id {
        Some(id) => id,
        None => OperationId::try_from(ids.new_id().to_string())
            .map_err(|err| ClinicalDocumentError::internal(err.message))?,
    };
    let op_id_str = op_id.as_str().to_owned();
    remote
        .create_grant(&document_id, &op_id, &unique_actions)
        .await
        .map_err(|mut err| {
            err.operation_id = Some(op_id_str);
            err
        })
}

pub async fn list_document_grants(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    document_id: &str,
) -> Result<ClinicalDocumentPage<DocumentGrant>> {
    require_read(access)?;
    let document_id = validate_uuid_v7(document_id, "El documento clínico")?;
    remote.list_grants(&document_id).await
}

pub async fn revoke_document_grant(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    grant_id: &str,
) -> Result<DocumentGrant> {
    require_owner_grant_access(access)?;
    let grant_id = validate_uuid_v7(grant_id, "El acceso temporal")?;
    let fresh = remote.refresh_access().await?;
    require_owner_grant_access(&fresh)?;
    if fresh.context.account_id != access.context.account_id
        || fresh.context.user_id != access.context.user_id
        || fresh.context.device_id != access.context.device_id
    {
        return Err(ClinicalDocumentError::permission_denied(
            "el acceso remoto no coincide con la sesión",
        ));
    }
    remote.revoke_grant(&grant_id).await
}

pub fn ephemeral_pdf_temp_dir() -> PathBuf {
    std::env::temp_dir().join("nightingale-ephemeral-pdfs")
}

pub fn purge_ephemeral_pdf_temp_dir() {
    let dir = ephemeral_pdf_temp_dir();
    if dir.exists() {
        crate::components::storage::blobs::purge_directory_tree(&dir);
        let _ = std::fs::remove_dir(&dir);
    }
}

pub fn write_ephemeral_pdf_temp_file(
    bytes: &[u8],
    file_name: &str,
    ids: &impl IdGenerator,
) -> Result<PathBuf> {
    let safe_name: String = file_name
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_') {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let suffix = if safe_name.is_empty() {
        "document.pdf".to_owned()
    } else {
        safe_name
    };
    let dir = ephemeral_pdf_temp_dir();
    std::fs::create_dir_all(&dir).map_err(|err| {
        ClinicalDocumentError::internal(format!("no se pudo preparar el directorio del PDF: {err}"))
    })?;
    let path = dir.join(format!("nightingale-{}-{}", ids.new_id(), suffix));
    std::fs::write(&path, bytes).map_err(|err| {
        ClinicalDocumentError::internal(format!("no se pudo preparar el PDF: {err}"))
    })?;
    Ok(path)
}

fn inherit_page_attributes(doc: &Document, page_dict: &mut Dictionary) {
    const INHERITABLE_KEYS: [&[u8]; 4] = [b"MediaBox", b"CropBox", b"Rotate", b"Resources"];
    let mut visited = HashSet::new();
    let mut current_parent = page_dict.get(b"Parent").ok().and_then(|o| o.as_reference().ok());

    while let Some(parent_id) = current_parent {
        if !visited.insert(parent_id) {
            break;
        }
        let Ok(parent_dict) = doc.get_dictionary(parent_id) else {
            break;
        };
        for key in INHERITABLE_KEYS {
            if !page_dict.has(key)
                && let Ok(val) = parent_dict.get(key)
            {
                page_dict.set(key.to_vec(), val.clone());
            }
        }
        current_parent = parent_dict
            .get(b"Parent")
            .ok()
            .and_then(|o| o.as_reference().ok());
    }
}

/// Concatenates already-downloaded official API PDFs in memory using `lopdf`,
/// preserving Letter page geometry, fonts, QR codes, signatures, and exact order.
pub fn merge_pdf_documents(pdfs: &[&[u8]]) -> Result<Vec<u8>> {
    if pdfs.is_empty() {
        return Err(ClinicalDocumentError::validation(
            "seleccione al menos un documento PDF emitido para el paquete de egreso",
        ));
    }
    if pdfs.len() > MAX_DISCHARGE_BUNDLE_ITEMS {
        return Err(ClinicalDocumentError::validation(format!(
            "el paquete de egreso admite como máximo {MAX_DISCHARGE_BUNDLE_ITEMS} copias PDF"
        )));
    }
    let total_bytes: usize = pdfs.iter().map(|b| b.len()).sum();
    if total_bytes > MAX_DISCHARGE_BUNDLE_INPUT_BYTES {
        return Err(ClinicalDocumentError::validation(
            "el tamaño combinado del paquete de egreso supera el límite permitido",
        ));
    }

    let mut parsed_docs = Vec::with_capacity(pdfs.len());
    let mut total_pages: usize = 0;
    for (idx, bytes) in pdfs.iter().enumerate() {
        if bytes.is_empty() || !bytes.starts_with(b"%PDF-") {
            return Err(ClinicalDocumentError::validation(format!(
                "el documento PDF #{} no tiene una cabecera PDF válida",
                idx + 1
            )));
        }
        let doc = Document::load_mem(bytes).map_err(|err| {
            ClinicalDocumentError::validation(format!(
                "no se pudo leer el documento PDF #{}: {err}",
                idx + 1
            ))
        })?;
        if doc.is_encrypted() {
            return Err(ClinicalDocumentError::validation(format!(
                "el documento PDF #{} está cifrado y no puede combinarse",
                idx + 1
            )));
        }
        let page_count = doc.get_pages().len();
        if page_count == 0 {
            return Err(ClinicalDocumentError::validation(format!(
                "el documento PDF #{} no contiene páginas",
                idx + 1
            )));
        }
        total_pages = total_pages.saturating_add(page_count);
        if total_pages > MAX_DISCHARGE_BUNDLE_PAGES {
            return Err(ClinicalDocumentError::validation(format!(
                "el paquete de egreso supera el máximo de {MAX_DISCHARGE_BUNDLE_PAGES} páginas combinadas"
            )));
        }
        parsed_docs.push(doc);
    }

    if parsed_docs.len() == 1 {
        return Ok(pdfs[0].to_vec());
    }

    let mut max_id: u32 = 1;
    let mut merged_objects: BTreeMap<ObjectId, Object> = BTreeMap::new();
    let mut ordered_pages: Vec<(ObjectId, Dictionary)> = Vec::new();

    for mut doc in parsed_docs {
        doc.renumber_objects_with(max_id);
        max_id = doc.max_id.saturating_add(1);

        let page_ids: Vec<ObjectId> = doc.get_pages().into_values().collect();
        let page_id_set: HashSet<ObjectId> = page_ids.iter().copied().collect();

        for page_id in &page_ids {
            let mut page_dict = doc
                .get_dictionary(*page_id)
                .map_err(|err| {
                    ClinicalDocumentError::internal(format!(
                        "página PDF inválida al fusionar paquete: {err}"
                    ))
                })?
                .clone();
            inherit_page_attributes(&doc, &mut page_dict);
            ordered_pages.push((*page_id, page_dict));
        }

        for (object_id, object) in doc.objects {
            if page_id_set.contains(&object_id) {
                continue;
            }
            if let Ok(dict) = object.as_dict()
                && let Ok(type_name) = dict.get(b"Type").and_then(Object::as_name)
                && matches!(type_name, b"Catalog" | b"Pages" | b"Outlines")
            {
                continue;
            }
            if let Ok(stream) = object.as_stream()
                && let Ok(type_name) = stream.dict.get(b"Type").and_then(Object::as_name)
                && matches!(type_name, b"ObjStm" | b"XRef")
            {
                continue;
            }
            merged_objects.insert(object_id, object);
        }
    }

    let mut merged = Document::with_version("1.5");
    merged.objects = merged_objects;
    merged.max_id = max_id;

    let pages_id = merged.new_object_id();
    let mut kids = Vec::with_capacity(ordered_pages.len());
    for (page_id, mut page_dict) in ordered_pages {
        page_dict.set("Parent", Object::Reference(pages_id));
        merged.objects.insert(page_id, Object::Dictionary(page_dict));
        kids.push(Object::Reference(page_id));
    }

    let pages_dict = dictionary! {
        "Type" => "Pages",
        "Kids" => kids.clone(),
        "Count" => kids.len() as i64,
    };
    merged.objects.insert(pages_id, Object::Dictionary(pages_dict));

    let catalog_id = merged.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    merged.trailer.set("Root", catalog_id);
    merged.renumber_objects();
    merged.compress();

    let mut out = Vec::new();
    merged.save_to(&mut out).map_err(|err| {
        ClinicalDocumentError::internal(format!(
            "no se pudo generar el PDF del paquete de egreso: {err}"
        ))
    })?;
    if out.is_empty() || !out.starts_with(b"%PDF-") {
        return Err(ClinicalDocumentError::internal(
            "el PDF combinado del paquete de egreso resultó inválido",
        ));
    }
    Ok(out)
}

pub async fn build_discharge_bundle_pdf(
    remote: &impl ClinicalDocumentOnlinePort,
    access: &AccountAccess,
    items: &[DischargeBundleItem],
) -> Result<DownloadedDocumentArtifact> {
    require_read(access)?;
    if items.is_empty() {
        return Err(ClinicalDocumentError::validation(
            "seleccione al menos un documento emitido para el paquete de egreso",
        ));
    }
    if items.len() > MAX_DISCHARGE_BUNDLE_ITEMS {
        return Err(ClinicalDocumentError::validation(format!(
            "el paquete de egreso admite como máximo {MAX_DISCHARGE_BUNDLE_ITEMS} copias PDF"
        )));
    }

    let mut validated = Vec::with_capacity(items.len());
    for item in items {
        let doc_id = validate_uuid_v7(&item.document_id, "El documento clínico")?;
        validated.push((doc_id, item.copy_kind));
    }

    let mut downloaded_bytes: Vec<Vec<u8>> = Vec::with_capacity(validated.len());
    let mut accumulated_bytes: usize = 0;
    for (doc_id, copy_kind) in validated {
        let artifact = remote.download_artifact(&doc_id, copy_kind).await?;
        accumulated_bytes = accumulated_bytes.saturating_add(artifact.bytes.len());
        if accumulated_bytes > MAX_DISCHARGE_BUNDLE_INPUT_BYTES {
            return Err(ClinicalDocumentError::validation(
                "el tamaño combinado del paquete de egreso supera el límite permitido",
            ));
        }
        downloaded_bytes.push(artifact.bytes);
    }

    let slices: Vec<&[u8]> = downloaded_bytes.iter().map(Vec::as_slice).collect();
    let merged = merge_pdf_documents(&slices)?;
    let byte_size = merged.len();
    Ok(DownloadedDocumentArtifact {
        bytes: merged,
        content_type: "application/pdf".to_owned(),
        file_name: "paquete-egreso.pdf".to_owned(),
        byte_size,
    })
}
