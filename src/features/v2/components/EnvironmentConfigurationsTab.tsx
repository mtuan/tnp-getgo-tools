import { useCallback, useEffect, useState, type ReactNode } from "react";
import { ArrowRight, BadgePercent, ClipboardCheck, Package, Pencil, QrCode, ReceiptText, ShieldCheck, UploadCloud } from "lucide-react";
import type { AppSettings, ConfigDeployItemId, ConfigDeployStateSnapshot } from "../../../shared/domain/models";
import { relativeTime } from "../../../shared/domain/relative-time";
import * as ui from "../../../shared/ui";
import { useToast } from "../../../shared/ui/Toast";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { V2ActionList, V2ActionRow } from "./V2ActionList";
import { confirmDeploy, deployButtonColor } from "../domain/deploy-confirm";

/**
 * The Configurations tab of the Firebase Dev and Prod pages: each configuration Tools keeps locally, its status
 * against what this environment last received (deploy state in git), and a sync action.
 */
export function EnvironmentConfigurationsTab({ locale, target, onNavigate, signedIn }: {
  locale: AppSettings["locale"]; target: "development" | "staging" | "production"; onNavigate(route: string): void;
  /** Signed in to this environment: Sync shows only then (the page shows the sign-in status and banner). */
  signedIn: boolean;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const toast = useToast();
  const [state, setState] = useState<ConfigDeployStateSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<ConfigDeployItemId | null>(null);
  const load = useCallback(() => window.getgo.getConfigDeployState(target).then(setState, (cause) => setError(cause instanceof Error ? cause.message : String(cause))), [target]);
  useEffect(() => { void load(); }, [load, target]);
  const sync = (id: ConfigDeployItemId, title: string) => {
    if (!confirmDeploy(target, copy.configProductionConfirm.replace("{name}", title), copy.configSyncConfirm.replace("{name}", title), { development: copy.environmentDev, staging: copy.environmentStaging })) return;
    void (async () => {
      setSyncing(id); setError(null);
      try {
        const result = id === "paymentPackages" ? await window.getgo.syncPaymentPackages(target) : await window.getgo.syncPaymentEvents(target);
        toast.show({ title: copy.configSynced.replace("{name}", title).replace("{count}", String(result.count)), description: result.stateNote });
        await load();
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setSyncing(null); }
    })();
  };
  const meta: Record<ConfigDeployItemId, { icon: ReactNode; title: string; description: string; route: string }> = {
    paymentPackages: { icon: <Package />, title: copy.configPaymentPackages, description: copy.configPaymentPackagesDescription, route: `/v2/environments/${target}/payment-packages?tab=configurations` },
    paymentEvents: { icon: <BadgePercent />, title: copy.configSaleEvents, description: copy.configSaleEventsDescription, route: `/v2/environments/${target}/sale-events?tab=configurations` },
  };
  return <>
    {error && <ui.ErrorFrame message={error} />}
    <V2ActionList>
      {/* While the deploy state loads, the synced rows keep their layout with skeleton values and buttons. */}
      {!state && !error && (Object.keys(meta) as ConfigDeployItemId[]).map((id) => <V2ActionRow key={id} icon={meta[id].icon} title={meta[id].title}
        description={meta[id].description} loading loadingLabel={copy.configLoading}
        details={[{ label: copy.status, value: null }, { label: copy.configItems, value: null }, { label: copy.configLastSync, value: null }]}
        actions={<ui.ControlGroup><ui.Skeleton shape="control" width="6em" /><ui.Skeleton shape="control" width="6em" /></ui.ControlGroup>} />)}
      {state?.items.map((item) => {
        const { icon, title, description, route } = meta[item.id];
        const status = !item.deployed ? "new" : item.deployed.hash === item.localHash ? "in-sync" : "changed";
        return <V2ActionRow key={item.id} icon={icon} title={title} description={description}
          tone={status === "in-sync" ? "success" : "warning"} active={syncing === item.id}
          details={[
            { label: copy.status, value: <ui.StatusBadge tone={status === "in-sync" ? "success" : status === "changed" ? "warning" : "info"}>
              {status === "in-sync" ? copy.contentV3StatusInSync : status === "changed" ? copy.contentV3StatusChanged : copy.contentV3StatusNew}</ui.StatusBadge> },
            { label: copy.configItems, value: item.count },
            { label: copy.configLastSync, value: item.deployed
              ? copy.configLastSyncValue.replace("{time}", relativeTime(item.deployed.deployedAt, locale)).replace("{computer}", item.deployed.deployedFrom)
              : copy.configNeverSynced },
          ]}
          actions={<ui.ControlGroup>
            <ui.Button icon={<Pencil />} onClick={() => onNavigate(route)}>{copy.configEdit}</ui.Button>
            {signedIn && <ui.Button variant="solid" color={deployButtonColor(target)} icon={<UploadCloud />} loading={syncing === item.id} disabled={syncing !== null}
              onClick={() => sync(item.id, title)}>{copy.configSync}</ui.Button>}
          </ui.ControlGroup>} />;
      })}
      {([
        ["access-policy", <ShieldCheck />, copy.configAccessPolicy, copy.configAccessPolicyDescription],
        ["orders", <ReceiptText />, copy.configOrders, copy.configOrdersDescription],
        ["payment-reviews", <ClipboardCheck />, copy.configPaymentReviews, copy.configPaymentReviewsDescription],
        ["vietqr", <QrCode />, copy.configVietQr, copy.configVietQrDescription],
      ] as const).map(([id, icon, rowTitle, rowDescription]) => <V2ActionRow key={id} icon={icon} title={rowTitle} description={rowDescription} tone="neutral"
        actions={<ui.Button icon={<ArrowRight />} onClick={() => onNavigate(`/v2/environments/${target}/${id}?tab=configurations`)}>{copy.configOpen}</ui.Button>} />)}
    </V2ActionList>
  </>;
}
