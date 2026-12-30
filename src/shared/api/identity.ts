import { invoke } from "@tauri-apps/api/core";
import {
  clearSensitiveSessionStorage,
  clearTransientUiSessionStorage,
} from "../ui/session-storage";
import type { ReviewSummary } from "./sync";

export interface AccountChoice { id: string; displayName: string; role: string; status: string }
export interface CreatePracticeInput {
  displayName: string;
  professionalName: string;
  timeZone: string;
  locationName: string;
  locationAddress: string;
  locationCountry: string;
  locationState: string;
  locationCity: string;
  enabledSpecialtyModules: string[];
}
export interface RegisterInput {
  fullName: string;
  email: string;
  username: string;
  password: string;
}
export interface OwnInvitation {
  id: string;
  accountId: string;
  accountDisplayName: string | null;
  inviteeUserId: string | null;
  hasRedeemCode?: boolean;
  createdByUserId: string;
  status: "pending" | "accepted" | "revoked" | "expired";
  createdAt: string | null;
  updatedAt: string | null;
  expiresAt: string;
  acceptedAt: string | null;
  version: number;
}
export interface InvitationAcceptanceResult {
  operationId: string;
  status: "accepted" | "duplicate";
  invitationId: string;
  accountId: string;
  membershipVersion: number;
}
export type LoginOutcome =
  | { status: "authenticated"; displayName: string; accounts: AccountChoice[] }
  | { status: "mfa_required"; methods: string[]; expiresAt: string };

export interface CoreStatus {
  lastSyncAt: number | null;
  reviews: ReviewSummary[];
  configured: boolean;
  signedIn: boolean;
  userId: string | null;
  accountId: string | null;
  access: "active" | "inactive" | "revoked" | "registration_required" | null;
  outcome: "complete" | "offline" | "retry_waiting" | "access_denied" | "recovery_required" | "failed" | null;
  sync: {
    phase: "idle" | "access" | "recovering" | "sending" | "downloading" | "rebuilding";
    cursorReady: boolean;
    snapshotPending: boolean;
    outbox: { pending: number; inFlight: number; unknown: number; retryable: number; conflicts: number; rejected: number; reviewRequired: number; otherEpoch: number; nextAttemptAt: number | null };
  } | null;
}

function parseIdentityError(error: unknown): { code: string | null; message: string | null } {
  if (typeof error === "object" && error !== null) {
    const record = error as { code?: unknown; message?: unknown };
    return {
      code: typeof record.code === "string" ? record.code : null,
      message: typeof record.message === "string" ? record.message : null,
    };
  }
  if (typeof error === "string" && error.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(error) as { code?: unknown; message?: unknown };
      return {
        code: typeof parsed.code === "string" ? parsed.code : null,
        message: typeof parsed.message === "string" ? parsed.message : null,
      };
    } catch {
      return { code: null, message: null };
    }
  }
  return { code: null, message: null };
}

export function extractIdentityErrorCode(error: unknown): string | null {
  return parseIdentityError(error).code;
}

export function extractIdentityErrorMessage(error: unknown, fallback: string): string {
  const message = parseIdentityError(error).message?.trim();
  return message && message.length > 0 ? message : fallback;
}

export const getCoreStatus = () => invoke<CoreStatus>("identity_get_status");
export const loginWithCredentials = (identifier: string, password: string) =>
  invoke<LoginOutcome>("identity_login_with_credentials", { identifier, password });
export const completeMfa = (code: string) =>
  invoke<LoginOutcome>("identity_complete_mfa", { code });
export const registerWithCredentials = (request: RegisterInput) =>
  invoke<LoginOutcome>("identity_register_with_credentials", { request });
export const listOwnInvitations = () =>
  invoke<OwnInvitation[]>("identity_list_own_invitations");
export const acceptInvitation = (invitationId: string) =>
  invoke<InvitationAcceptanceResult>("identity_accept_invitation", { invitationId });
export const redeemInvitation = (code: string) =>
  invoke<InvitationAcceptanceResult>("identity_redeem_invitation", { code });

export interface OwnDeviceSummary {
  id: string;
  userId: string;
  displayName: string;
  status: "active" | "revoked" | string;
  clientVersion: string;
  localSchemaVersion: number;
  lastSeenAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  version: number;
}

export interface OwnDevicesResult {
  currentDeviceId: string;
  items: OwnDeviceSummary[];
  total: number;
}

export interface DeviceRevokeResult {
  revokedDeviceId: string;
  revokedCurrentDevice: boolean;
}

export interface DeviceTokenRotatedResult {
  deviceId: string;
  tokenId: string;
  issuedAt: string;
}

export const listOwnDevices = () =>
  invoke<OwnDevicesResult>("identity_list_own_devices");
export const revokeOwnDevice = (deviceId: string) =>
  invoke<DeviceRevokeResult>("identity_revoke_own_device", { deviceId });
export const rotateOwnDeviceToken = (deviceId: string) =>
  invoke<DeviceTokenRotatedResult>("identity_rotate_own_device_token", { deviceId });
export interface LocalAccountSummary {
  accountId: string;
  displayName: string | null;
  role: "owner" | "assistant";
  accessStatus: "active" | "inactive" | "revoked" | "registration_required";
  accountStatus: string | null;
  isSelected: boolean;
  checkedAtMillis: number;
}

export const listAccounts = () => invoke<AccountChoice[]>("identity_list_accounts");
export const listLocalAccounts = () =>
  invoke<LocalAccountSummary[]>("identity_list_local_accounts");
export const switchAccount = async (accountId: string) => {
  const result = await invoke<LocalAccountSummary>("identity_switch_account", { accountId });
  clearTransientUiSessionStorage();
  return result;
};
export const createPractice = (request: CreatePracticeInput) =>
  invoke<AccountChoice>("identity_create_practice", { request });
export const activateAccount = (accountId: string) => invoke<void>("identity_activate_account", { accountId });
export const logout = async () => {
  try {
    await invoke<void>("identity_logout");
  } finally {
    clearSensitiveSessionStorage();
  }
};
export interface SyncCycleReport {
  outcome?: CoreStatus["outcome"];
}

export function isSyncCycleComplete(report: unknown): boolean {
  return (
    typeof report === "object" &&
    report !== null &&
    (report as { outcome?: unknown }).outcome === "complete"
  );
}

export const syncNow = () => invoke<SyncCycleReport>("sync_now");
