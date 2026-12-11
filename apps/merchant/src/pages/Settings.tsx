import { useSearchParams } from "react-router-dom";
import { ErrorState, OfflineState, Skeleton, SlowBar, Tabs, useOnline } from "@cral/ui/v2";
import { SettingsHead } from "../components/settings/SettingsHead.js";
import { useProfile } from "../lib/settings-api.js";
import { SETTINGS_LEDE, SETTINGS_TABS, settingsTab, tabLabel, type SettingsTab } from "../lib/settings-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import { BusinessTab } from "./settings/BusinessTab.js";
import { PayoutsTab } from "./settings/PayoutsTab.js";
import { NotificationsTab } from "./settings/NotificationsTab.js";
import { SecurityTab } from "./settings/SecurityTab.js";
import "../components/vehicles/vehicles.css";
import "../components/settings/settings.css";

/**
 * Settings - one tabbed page on `@cral/ui/v2` (Phase 7 M9a: the frame,
 * Business / My profile and Payouts; M9b: Notifications and Security).
 * Every tab reads the profile, so the frame owns its states. Four tabs,
 * same keys and URLs: "People" (team roles) is deferred to its own phase
 * - a read-only roster would fabricate trust.
 * `/settings/security` and `/settings/notifications` still redirect to
 * `?tab=<key>` (App.tsx). Not from a canvas file: v2 tokens.
 */
export function Settings(): JSX.Element {
  const [params, setParams] = useSearchParams();
  const online = useOnline();
  const q = useProfile();
  const profile = q.data;
  const loading = !profile && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  const tab = settingsTab(params.get("tab"));
  const setTab = (key: string) => setParams(key === "business" ? {} : { tab: key }, { replace: true });

  usePageTitle(`Settings - ${tabLabel(tab, profile?.owner_type)}`);

  // Every tab reads the profile (Security and Notifications need the
  // verified phone, the name and the account status).
  let panel: JSX.Element;
  if (!profile) {
    if (loading && online) {
      panel = (
        <>
          {slow && <SlowBar />}
          <Skeleton h={220} r={16} />
          <Skeleton h={160} r={16} />
        </>
      );
    } else if (online && !q.isPending) {
      panel = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      panel = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (tab === "business") {
    panel = <BusinessTab profile={profile} />;
  } else if (tab === "payouts") {
    panel = <PayoutsTab profile={profile} />;
  } else if (tab === "notifications") {
    panel = <NotificationsTab profile={profile} />;
  } else {
    panel = <SecurityTab profile={profile} />;
  }

  return (
    <div className="m-vh m-set" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Settings</h1>
          <p className="m-vh__muted">{SETTINGS_LEDE}</p>
        </div>
      </header>
      {profile && <SettingsHead profile={profile} />}
      {!online && profile && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      <Tabs
        label="Settings sections"
        idBase="m-set"
        value={tab}
        onChange={setTab}
        items={SETTINGS_TABS.map((key: SettingsTab) => ({ id: key, label: tabLabel(key, profile?.owner_type) }))}
      />
      <div role="tabpanel" id={`m-set-panel-${tab}`} aria-labelledby={`m-set-tab-${tab}`} className="m-set-panel">
        {panel}
      </div>
    </div>
  );
}
