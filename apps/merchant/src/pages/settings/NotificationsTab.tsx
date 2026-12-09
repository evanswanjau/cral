import { useMemo, useState } from "react";
import { ErrorState, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { useQueryClient } from "@tanstack/react-query";
import { AlertMatrix } from "../../components/settings/AlertMatrix.js";
import { SaveBarV2 } from "../../components/settings/SaveBarV2.js";
import { useToast } from "../../components/portal/Toast.js";
import {
  useNotificationPreferences,
  useUpdateNotificationPreferences,
  type NotificationCategory,
} from "../../lib/notifications-api.js";
import { prefsBody, prefsDirty, prefsDraft, type ChannelKey, type PrefsDraft } from "../../lib/notifications-view.js";
import { apiWords } from "../../lib/parts-orders-view.js";
import type { MerchantProfile } from "../../lib/settings-api.js";
import { tabLabel } from "../../lib/settings-view.js";
import { useSlow } from "../../lib/use-slow.js";
import "../../components/vehicles/vehicles.css";
import "../../components/settings/settings.css";

const GREEN = "#57D69E";
const RED = "#D81E32";

/**
 * Settings -> Notifications on v2 (Phase 7 M9b): the category x channel
 * matrix from `GET /merchant/notification-preferences`, saved with
 * `PUT` (`prefsBody`: every category, a locked channel always on, so
 * never a 422 `channel_locked`). A locked switch is disabled and says why
 * (v1 toasted "it's about your money", wrong for the reviewer row). SMS is
 * claimed only with a verified phone. Not from a canvas file: v2 tokens.
 */
export function NotificationsTab({ profile }: { profile: MerchantProfile }): JSX.Element {
  const toast = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const q = useNotificationPreferences();
  const save = useUpdateNotificationPreferences();
  const rows = q.data?.categories;
  const base = useMemo(() => (rows ? prefsDraft(rows) : null), [rows]);
  const [draft, setDraft] = useState<PrefsDraft | null>(null);
  const loading = !rows && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  if (!rows || !base) {
    if (loading && online) {
      return (
        <>
          {slow && <SlowBar />}
          <Skeleton h={320} r={16} />
        </>
      );
    }
    if (online && !q.isPending) return <ErrorState onRetry={() => void q.refetch()} />;
    return <OfflineState onRetry={() => void q.refetch()} />;
  }

  const list = rows;
  const current = draft ?? base;
  const dirty = prefsDirty(base, current);

  function flip(category: NotificationCategory, channel: ChannelKey, next: boolean): void {
    const row = current[category] ?? { sms: false, email: false };
    setDraft({ ...current, [category]: { ...row, [channel]: next } });
  }

  async function onSave(): Promise<void> {
    try {
      await save.mutateAsync(prefsBody(current, list));
      setDraft(null);
      toast("Notification settings saved.", GREEN);
    } catch (e) {
      void qc.invalidateQueries({ queryKey: ["notification-preferences"] });
      toast(apiWords(e, "That didn't save. Try again."), RED);
    }
  }

  return (
    <>
      <div className="m-vh-body__main">
        <AlertMatrix
          rows={list}
          draft={current}
          phoneVerified={Boolean(profile.phone_verified)}
          profileTab={tabLabel("business", profile.owner_type)}
          online={online}
          onFlip={flip}
        />
      </div>
      {dirty && (
        <SaveBarV2
          message="Unsaved changes on this page"
          saving={save.isPending}
          online={online}
          onSave={() => void onSave()}
          onDiscard={() => setDraft(null)}
        />
      )}
    </>
  );
}
