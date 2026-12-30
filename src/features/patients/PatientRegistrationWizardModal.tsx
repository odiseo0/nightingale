import { useEffect, useRef, useState } from "react";
import Modal from "../../components/primitives/Modal";
import PatientForm from "./PatientForm";

interface Props {
  open: boolean;
  zone: string;
  pediatricsActive: boolean;
  canBook?: boolean;
  initialFullName?: string;
  onClose: () => void;
  onRegistered: (patientId: string) => void;
  onRegisteredAndBook?: (patientId: string) => void;
}

/** Modal de alta administrativa rápida basado en el formulario único PatientForm. */
export default function PatientRegistrationWizardModal({
  open,
  zone,
  pediatricsActive,
  canBook = false,
  initialFullName = "",
  onClose,
  onRegistered,
  onRegisteredAndBook,
}: Props) {
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const wasOpenRef = useRef(false);
  const [instanceKey, setInstanceKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setInstanceKey((n) => n + 1);
      setDirty(false);
      setSaving(false);
      setConfirmDiscard(false);
    }
    wasOpenRef.current = open;
  }, [open]);

  function handleRequestClose() {
    if (saving) return;
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    setDirty(false);
    onClose();
  }

  return (
    <Modal
      open={open}
      title="Registrar paciente"
      maxWidth={640}
      closedBy={saving ? "none" : dirty ? "closerequest" : "any"}
      initialFocusRef={fullNameInputRef}
      onClose={handleRequestClose}
    >
      {open && (
        <PatientForm
          key={instanceKey}
          mode="quick"
          zone={zone}
          pediatricsActive={pediatricsActive}
          canBook={canBook && Boolean(onRegisteredAndBook)}
          initialFullName={initialFullName}
          initialFocusRef={fullNameInputRef}
          confirmDiscard={confirmDiscard}
          onCancelDiscard={() => setConfirmDiscard(false)}
          onConfirmDiscard={() => {
            setConfirmDiscard(false);
            setDirty(false);
            onClose();
          }}
          onDirtyChange={setDirty}
          onSavingChange={setSaving}
          onCancel={handleRequestClose}
          onSaved={({ patientId, intent }) => {
            setConfirmDiscard(false);
            setDirty(false);
            if (intent === "save_and_book" && onRegisteredAndBook) {
              onRegisteredAndBook(patientId);
              return;
            }
            onRegistered(patientId);
          }}
        />
      )}
    </Modal>
  );
}
