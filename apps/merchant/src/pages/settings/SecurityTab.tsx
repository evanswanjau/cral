import { useState } from "react";
import { Button, Sheet, useOnline } from "@cral/ui/v2";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CloseAccount, CloseAccountConfirm } from "../../components/settings/CloseAccount.js";
import { SessionsCard } from "../../components/settings/SessionsCard.js";
import { SigningIn, TwoFactorOffForm, type PasswordForm } from "../../components/settings/SigningIn.js";
import { useToast } from "../../components/portal/Toast.js";
import { ApiClientError } from "../../lib/api.js";
import {
  cancelAccountDeletion,
  changePassword,
  disable2fa,
  enable2fa,
  getTwoFactorState,
  listSessions,
  requestAccountDeletion,
  revokeAllSessions,
} from "../../lib/auth-api.js";
import { apiWords } from "../../lib/parts-orders-view.js";
import type { MerchantProfile } from "../../lib/settings-api.js";
import { canConfirm, confirmName, passwordDoneWords, revokedWords } from "../../lib/security-view.js";
import { tabLabel } from "../../lib/settings-view.js";
import "../../components/vehicles/vehicles.css";
import "../../components/settings/settings.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

const CLOSED_PASSWORD: PasswordForm = { open: false, current: "", next: "", error: null, saving: false };

/**
 * Settings -> Security on v2 (Phase 7 M9b). Same calls, bodies and order
 * as v1: `POST /auth/password/change`, `GET /auth/2fa`,
 * `POST /auth/2fa/enable`, `DELETE /auth/2fa {password}` (never a code),
 * `GET /auth/sessions`, `POST /auth/sessions/revoke-all`,
 * `POST|DELETE /auth/account/deletion` then `["merchant-profile"]` (and
 * `["sessions"]`) re-read. No token handling here. 2FA off and closing
 * the account ask first in a Sheet, which stays open while its call runs
 * and on a failure. v1's "on a new device" (every sign-in asks) and its
 * listing and payout promises on closing are gone. Not from a canvas
 * file: v2 tokens.
 */
export function SecurityTab({ profile }: { profile: MerchantProfile }): JSX.Element {
  const qc = useQueryClient();
  const toast = useToast();
  const online = useOnline();
  const twoFa = useQuery({ queryKey: ["2fa"], queryFn: getTwoFactorState });
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: listSessions });

  const [pw, setPw] = useState<PasswordForm>(CLOSED_PASSWORD);
  const [twoFaBusy, setTwoFaBusy] = useState(false);
  const [offOpen, setOffOpen] = useState(false);
  const [offPassword, setOffPassword] = useState("");
  const [offError, setOffError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [keeping, setKeeping] = useState(false);

  const phoneVerified = Boolean(profile.phone_verified);
  const name = confirmName(profile);

  async function onPasswordSubmit(): Promise<void> {
    setPw((p) => ({ ...p, saving: true, error: null }));
    try {
      const { sessions_revoked } = await changePassword(pw.current, pw.next);
      setPw(CLOSED_PASSWORD);
      void qc.invalidateQueries({ queryKey: ["sessions"] });
      toast(passwordDoneWords(sessions_revoked), GREEN);
    } catch (e) {
      const message = apiWords(e, "That didn't work. Try again.");
      // A wrong current password (401) belongs to that field; a breached
      // or short new one (`field: new_password`) to the new one.
      const onNew = e instanceof ApiClientError && e.field === "new_password";
      setPw((p) => ({
        ...p,
        saving: false,
        current: onNew ? p.current : "",
        error: { field: onNew ? "next" : "current", message },
      }));
    }
  }

  async function turnOn(): Promise<void> {
    setTwoFaBusy(true);
    try {
      await enable2fa();
      await qc.invalidateQueries({ queryKey: ["2fa"] });
      toast("SMS code at sign-in is on.", GREEN);
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["2fa"] });
      toast(apiWords(e, "That didn't turn on. Try again."), RED);
    } finally {
      setTwoFaBusy(false);
    }
  }

  function closeOff(): void {
    setOffOpen(false);
    setOffPassword("");
    setOffError(null);
  }

  async function turnOff(): Promise<void> {
    setTwoFaBusy(true);
    setOffError(null);
    try {
      // Password only: the Settings switch never sends a code.
      await disable2fa(offPassword);
      closeOff();
      await qc.invalidateQueries({ queryKey: ["2fa"] });
      toast("SMS code at sign-in is off.", GREEN);
    } catch (e) {
      setOffError(apiWords(e, "That didn't work. Try again."));
      setOffPassword("");
    } finally {
      setTwoFaBusy(false);
    }
  }

  async function onRevokeAll(): Promise<void> {
    setRevoking(true);
    try {
      const { revoked } = await revokeAllSessions();
      await qc.invalidateQueries({ queryKey: ["sessions"] });
      toast(revokedWords(revoked), GREEN);
    } catch (e) {
      toast(apiWords(e, "The other devices weren't signed out. Try again."), RED);
    } finally {
      setRevoking(false);
    }
  }

  function dismissClose(): void {
    setCloseOpen(false);
    setTyped("");
    setCloseError(null);
  }

  async function onCloseAccount(): Promise<void> {
    setClosing(true);
    setCloseError(null);
    try {
      await requestAccountDeletion();
      await qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      await qc.invalidateQueries({ queryKey: ["sessions"] });
      dismissClose();
      toast("Your account is closing. Other devices are signed out.", GREEN);
    } catch (e) {
      // Shown inside the sheet, which stays open.
      setCloseError(apiWords(e, "That didn't work. Try again."));
    } finally {
      setClosing(false);
    }
  }

  async function onKeep(): Promise<void> {
    setKeeping(true);
    try {
      await cancelAccountDeletion();
      await qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      toast("Your account is active again.", GREEN);
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["merchant-profile"] });
      toast(apiWords(e, "That didn't work. Try again."), RED);
    } finally {
      setKeeping(false);
    }
  }

  return (
    <>
      <div className="m-vh-body">
        <div className="m-vh-body__main">
          <SigningIn
            password={pw}
            twoFactor={twoFa.data}
            twoFactorLoading={!twoFa.data && twoFa.fetchStatus === "fetching"}
            twoFactorFailed={twoFa.isError}
            twoFactorBusy={twoFaBusy}
            phoneVerified={phoneVerified}
            profileTab={tabLabel("business", profile.owner_type)}
            online={online}
            onPasswordOpen={() => setPw({ ...CLOSED_PASSWORD, open: true })}
            onPasswordCancel={() => setPw(CLOSED_PASSWORD)}
            onCurrent={(v) => setPw((p) => ({ ...p, current: v, error: p.error?.field === "current" ? null : p.error }))}
            onNext={(v) => setPw((p) => ({ ...p, next: v, error: p.error?.field === "next" ? null : p.error }))}
            onPasswordSubmit={() => void onPasswordSubmit()}
            onTwoFactorToggle={() => {
              if (twoFa.data?.enabled) setOffOpen(true);
              else void turnOn();
            }}
            onTwoFactorRetry={() => void twoFa.refetch()}
          />
          <SessionsCard
            rows={sessions.data?.data}
            loading={!sessions.data && sessions.fetchStatus === "fetching"}
            failed={sessions.isError}
            online={online}
            revoking={revoking}
            onRetry={() => void sessions.refetch()}
            onRevokeAll={() => void onRevokeAll()}
          />
        </div>
        <div className="m-vh-body__side">
          <CloseAccount
            status={profile.account_status}
            scheduledAt={profile.deletion_scheduled_at}
            online={online}
            keeping={keeping}
            onClose={() => setCloseOpen(true)}
            onKeep={() => void onKeep()}
          />
        </div>
      </div>

      {offOpen && (
        <Sheet
          open
          onClose={() => {
            if (!twoFaBusy) closeOff();
          }}
          title="Turn off the SMS code?"
          footer={
            <div className="m-vh-sheet__foot">
              <Button variant="secondary" data-autofocus disabled={twoFaBusy} onClick={closeOff}>
                Back
              </Button>
              <Button variant="danger" loading={twoFaBusy} disabled={!online || offPassword.length === 0} onClick={() => void turnOff()}>
                Turn off
              </Button>
            </div>
          }
        >
          <TwoFactorOffForm
            password={offPassword}
            error={offError}
            canSubmit={online && offPassword.length > 0 && !twoFaBusy}
            onPassword={(v) => {
              setOffPassword(v);
              setOffError(null);
            }}
            onSubmit={() => void turnOff()}
          />
          {!online && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
        </Sheet>
      )}

      {closeOpen && (
        <Sheet
          open
          onClose={() => {
            if (!closing) dismissClose();
          }}
          title="Close this account?"
          footer={
            <div className="m-vh-sheet__foot">
              <Button
                variant="secondary"
                data-autofocus
                disabled={closing}
                onClick={dismissClose}
              >
                Back
              </Button>
              <Button variant="danger" loading={closing} disabled={!online || !canConfirm(typed, name)} onClick={() => void onCloseAccount()}>
                Close account
              </Button>
            </div>
          }
        >
          <CloseAccountConfirm name={name} typed={typed} onTyped={setTyped} />
          {closeError && (
            <p className="m-vh__error" role="alert">
              {closeError}
            </p>
          )}
          {!online && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
        </Sheet>
      )}
    </>
  );
}
