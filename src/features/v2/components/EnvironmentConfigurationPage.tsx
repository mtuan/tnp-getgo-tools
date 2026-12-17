import { useCallback, useEffect, useState } from "react";
import { Plus, UploadCloud } from "lucide-react";
import type { AppSettings, PaymentPackage } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { PaymentPackagesManager } from "../../payment-packages/components/PaymentPackagesManager";
import { PaymentEventsManager } from "../../payment-packages/components/PaymentEventsManager";
import { AccessPolicyManager } from "../../payment-packages/components/AccessPolicyManager";
import { VietQrConfigurationPanel } from "../../payment-packages/components/VietQrConfigurationPanel";
import { BillingOrdersPage } from "../../payment-orders/components/BillingOrdersPage";
import { PaymentReviewsPage } from "../../payment-orders/components/PaymentReviewsPage";
import { EnvironmentTargetContext } from "../../authentication/components/AuthContext";
import { EnvironmentSignInBanner, NotSignedInStatus, useEnvironmentSignIn } from "./EnvironmentSignIn";
import { confirmDeploy, deployButtonColor } from "../domain/deploy-confirm";

export const environmentConfigurationIds = ["payment-packages", "sale-events", "access-policy", "orders", "payment-reviews", "vietqr"] as const;
/** Pages that read and write this environment's Firebase directly, with nothing local to sync. */
const firebaseOnly: readonly EnvironmentConfigurationId[] = ["access-policy", "orders", "payment-reviews", "vietqr"];
export type EnvironmentConfigurationId = (typeof environmentConfigurationIds)[number];

/**
 * One configuration of the Firebase Dev and Prod pages, at /v2/environments/<env>/<id>?tab=configurations:
 * the same editors the Payments and Access pages use, with Add and Sync for this environment in the header.
 */
export function EnvironmentConfigurationPage({ locale, target, configId, route, onNavigate }: {
  locale: AppSettings["locale"]; target: "development" | "staging" | "production"; configId: EnvironmentConfigurationId;
  /** The current route; the orders page keeps the open order in `&order=`. */
  route: string;
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const toast = ui.useToast();
  const [packages, setPackages] = useState<PaymentPackage[] | null>(null);
  const [createRequest, setCreateRequest] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handled = useCallback(() => setCreateRequest(0), []);
  useEffect(() => {
    if (firebaseOnly.includes(configId)) return;
    void window.getgo.listPaymentPackages().then(setPackages, (cause) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [configId]);
  const titles: Record<EnvironmentConfigurationId, string> = {
    "payment-packages": copy.configPaymentPackages, "sale-events": copy.configSaleEvents, "access-policy": copy.configAccessPolicy,
    orders: copy.configOrders, "payment-reviews": copy.configPaymentReviews, vietqr: copy.configVietQr,
  };
  const title = titles[configId];
  const url = new URL(route, "app://getgo");
  const selectOrder = (orderId: string | null) => {
    const next = new URL(url);
    if (orderId) next.searchParams.set("order", orderId); else next.searchParams.delete("order");
    onNavigate(`${next.pathname}${next.search}`);
  };
  // Syncing and the Firebase-only pages need this environment's sign-in: shown up front, never as a dialog on Sync.
  const signIn = useEnvironmentSignIn(target, null);
  const sync = () => {
    if (!confirmDeploy(target, copy.configProductionConfirm.replace("{name}", title), copy.configSyncConfirm.replace("{name}", title), { development: copy.environmentDev, staging: copy.environmentStaging })) return;
    void (async () => {
      setSyncing(true); setError(null);
      try {
        const result = configId === "payment-packages" ? await window.getgo.syncPaymentPackages(target) : await window.getgo.syncPaymentEvents(target);
        toast.show({ title: copy.configSynced.replace("{name}", title).replace("{count}", String(result.count)), description: result.stateNote, variant: "success" });
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setSyncing(false); }
    })();
  };
  // Firebase-only pages save or act straight on Firebase themselves; the others edit local files, then sync.
  const actions = signIn.signedInAs === null ? <NotSignedInStatus locale={locale} /> : firebaseOnly.includes(configId) ? undefined : <ui.ControlGroup>
    <ui.Button icon={<Plus />} disabled={!packages} onClick={() => setCreateRequest((value) => value + 1)}>{configId === "payment-packages" ? copy.configAddPackage : copy.configAddEvent}</ui.Button>
    {signIn.signedIn && <ui.Button variant="solid" color={deployButtonColor(target)} icon={<UploadCloud />} loading={syncing} disabled={!packages} onClick={sync}>{copy.configSync}</ui.Button>}
  </ui.ControlGroup>;
  // The VietQR page puts its own actions (Set up, Disable) in the header.
  return <section className="v2-job-page">
    {configId !== "vietqr" && <ui.PageHeader title={title} actions={actions} />}
    <EnvironmentSignInBanner locale={locale} target={target} signIn={signIn} projectId={null} />
    {error && <ui.ErrorFrame message={error} />}
    {/* Shared pages read and write this page's environment, whatever Tools is set to. */}
    <EnvironmentTargetContext.Provider value={target}>
    {configId === "access-policy" ? <AccessPolicyManager locale={locale} />
      : configId === "orders" ? <BillingOrdersPage locale={locale} selectedOrderId={url.searchParams.get("order")} onSelectedOrderChange={selectOrder} />
      : configId === "payment-reviews" ? <PaymentReviewsPage locale={locale} />
      : configId === "vietqr" ? <VietQrConfigurationPanel locale={locale} environment={target} title={title} />
      : !packages ? <ui.PageLoading label={copy.configLoading} />
      : configId === "payment-packages"
        ? <PaymentPackagesManager locale={locale} items={packages} onItemsChange={setPackages} createRequest={createRequest} onCreateRequestHandled={handled} />
        : <PaymentEventsManager locale={locale} packages={packages} createRequest={createRequest} onCreateRequestHandled={handled} />}
    </EnvironmentTargetContext.Provider>
  </section>;
}
