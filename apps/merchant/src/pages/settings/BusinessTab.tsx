import { useMemo, useState } from "react";
import { Button, Sheet, useOnline } from "@cral/ui/v2";
import { useQueryClient } from "@tanstack/react-query";
import { AccountDocs } from "../../components/settings/AccountDocs.js";
import { PhoneVerify } from "../../components/settings/PhoneVerify.js";
import { ProfileFields } from "../../components/settings/ProfileFields.js";
import { SaveBarV2 } from "../../components/settings/SaveBarV2.js";
import { useToast } from "../../components/portal/Toast.js";
import { apiBlob } from "../../lib/api.js";
import { apiWords } from "../../lib/parts-orders-view.js";
import {
  useRequestProfileChange,
  useUpdateProfile,
  useUploadAccountDocument,
  useWithdrawProfileChangeRequest,
  type AccountDocKind,
  type MerchantProfile,
} from "../../lib/settings-api.js";
import {
  LOCKED_WORDS,
  canEditProfile,
  canVerifyPhone,
  changeFieldsWords,
  profileDraft,
  profileMode,
  profilePatch,
  profileSaveWords,
  type ProfileDraft,
  type ProfileField,
} from "../../lib/settings-view.js";
import "../../components/vehicles/vehicles.css";
import "../../components/settings/settings.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * Settings -> Business (companies) / "My profile" (individuals) on v2
 * (Phase 7 M9a). The fields mirror onboarding's "Your details".
 *
 * **Locked after submission.** `PATCH /merchant/profile` is 409
 * `profile_locked` then; "Request a change" sends the edit as
 * `POST /merchant/profile/change-request`, Ops approves it and the
 * account is reviewed again (`approved_at` cleared). A pending change can
 * be withdrawn (`DELETE`), after a confirm. Documents upload through
 * `POST /merchant/onboarding/documents`; a rejected or expiring one even
 * on a locked account. The phone can be verified whenever it is
 * unverified and unedited, locked or not (`canVerifyPhone`). Same calls
 * and payloads as v1, except phone verification no longer PATCHes
 * `/merchant/onboarding` first. Not from a canvas file: v2 tokens.
 */
export function BusinessTab({ profile }: { profile: MerchantProfile }): JSX.Element {
  const toast = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const directSave = useUpdateProfile();
  const requestChange = useRequestProfileChange();
  const withdraw = useWithdrawProfileChangeRequest();
  const upload = useUploadAccountDocument();

  const base = useMemo(() => profileDraft(profile), [profile]);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [uploading, setUploading] = useState<AccountDocKind | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const current = draft ?? base;

  const mode = profileMode(profile, editing);
  const canEdit = canEditProfile(mode);
  const patch = profilePatch(base, current);
  const dirty = Object.keys(patch).length > 0;
  const saving = directSave.isPending || requestChange.isPending;
  const pending = profile.pending_change;

  const set = (k: ProfileField, v: string) => setDraft({ ...current, [k]: v });

  function stopEditing(): void {
    setDraft(null);
    setEditing(false);
  }

  async function onSave(): Promise<void> {
    try {
      if (profile.profile_locked) {
        await requestChange.mutateAsync(patch);
        toast("Change sent for review.", GREEN);
      } else {
        await directSave.mutateAsync(patch);
        toast("Details saved.", GREEN);
      }
      stopEditing();
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      toast(apiWords(e, "That didn't save. Try again."), RED);
    }
  }

  async function onWithdraw(): Promise<void> {
    try {
      await withdraw.mutateAsync();
      setAsking(false);
      toast("Change withdrawn.", GREEN);
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      toast(apiWords(e, "That change wasn't withdrawn. Try again."), RED);
    }
  }

  async function onUpload(kind: AccountDocKind, file: File): Promise<void> {
    setUploading(kind);
    try {
      await upload.mutateAsync({ kind, file });
      toast("Uploaded. A CRAL reviewer will check it.", GREEN);
    } catch (e) {
      toast(apiWords(e, "That file didn't upload. Try again."), RED);
    } finally {
      setUploading(null);
    }
  }

  async function onView(documentId: string): Promise<void> {
    setOpening(documentId);
    try {
      const blob = await apiBlob(`/merchant/onboarding/documents/${documentId}`);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (e) {
      toast(apiWords(e, "That document didn't open. Try again."), RED);
    } finally {
      setOpening(null);
    }
  }

  const words = profileSaveWords(mode);
  return (
    <>
      {mode === "pending" && pending && (
        <div className="m-set-note is-pending" role="status">
          <span>A change is waiting for review: {changeFieldsWords(pending.changes)}.</span>
          <Button variant="secondary" size="sm" disabled={!online} onClick={() => setAsking(true)}>
            Withdraw
          </Button>
        </div>
      )}
      {mode === "locked" && (
        <div className="m-set-note">
          <span>{LOCKED_WORDS}</span>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
            Request a change
          </Button>
        </div>
      )}
      {mode === "requesting" && !dirty && (
        <div className="m-set-note">
          <span>Edit the details below, then send the change for review.</span>
          <Button variant="ghost" size="sm" onClick={stopEditing}>
            Cancel
          </Button>
        </div>
      )}

      <div className="m-vh-body">
        <div className="m-vh-body__main">
          <ProfileFields
            profile={profile}
            draft={current}
            canEdit={canEdit}
            onChange={set}
            phoneExtra={canVerifyPhone(profile, dirty) ? <PhoneVerify flash={toast} /> : null}
          />
        </div>
        <div className="m-vh-body__side">
          <AccountDocs
            documents={profile.documents}
            isCompany={profile.owner_type === "company"}
            canEdit={canEdit}
            pending={mode === "pending"}
            online={online}
            uploading={uploading}
            opening={opening}
            onUpload={(kind, file) => void onUpload(kind, file)}
            onView={(id) => void onView(id)}
          />
        </div>
      </div>

      {dirty && <SaveBarV2 message={words.message} label={words.label} saving={saving} online={online} onSave={() => void onSave()} onDiscard={stopEditing} />}

      {asking && pending && (
        <Sheet
          open
          onClose={() => {
            if (!withdraw.isPending) setAsking(false);
          }}
          title="Withdraw this change?"
          footer={
            <div className="m-vh-sheet__foot">
              <Button variant="secondary" data-autofocus disabled={withdraw.isPending} onClick={() => setAsking(false)}>
                Keep it
              </Button>
              <Button variant="danger" loading={withdraw.isPending} disabled={!online} onClick={() => void onWithdraw()}>
                Withdraw
              </Button>
            </div>
          }
        >
          <div className="m-vh-sheet">
            <p>The change to {changeFieldsWords(pending.changes)} won't go to review. The details on file stay as they are.</p>
          </div>
        </Sheet>
      )}
    </>
  );
}
