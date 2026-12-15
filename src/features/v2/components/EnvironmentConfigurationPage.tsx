import { useCallback, useEffect, useState } from "react";
import { Plus, UploadCloud } from "lucide-react";
import type { AppSettings, PaymentPackage } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";
import { useAuth } from "../../authentication/components/AuthContext";
import { PaymentPackagesManager } from "../../payment-packages/components/PaymentPackagesManager";
import { PaymentEventsManager } from "../../payment-packages/components/PaymentEventsManager";
import { AccessPolicyManager } from "../../payment-packages/components/AccessPolicyManager";

export const environmentConfigurationIds = ["payment-packages", "sale-events", "access-policy"] as const;
export type EnvironmentConfigurationId = (typeof environmentConfigurationIds)[number];

/**
 * One configuration of the Firebase Dev and Prod pages, at /v2/environments/<env>/<id>?tab=configurations:
 * the same editors the Payments and Access pages use, with Add and Sync for this environment in the header.
 */
export function EnvironmentConfigurationPage({ locale, target, configId }: {
  locale: AppSettings["locale"]; target: "development" | "production"; configId: EnvironmentConfigurationId;
}) {
  const copy = (locale === "vi" ? vi : en).v2Workflow;
  const auth = useAuth();
  const toast = ui.useToast();
  const [packages, setPackages] = useState<PaymentPackage[] | null>(null);
  const [createRequest, setCreateRequest] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handled = useCallback(() => setCreateRequest(0), []);
  useEffect(() => {
    if (configId === "access-policy") return;
    void window.getgo.listPaymentPackages().then(setPackages, (cause) => setError(cause instanceof Error ? cause.message : String(cause)));
  }, [configId]);
  const title = configId === "payment-packages" ? copy.configPaymentPackages : configId === "sale-events" ? copy.configSaleEvents : copy.configAccessPolicy;
  const sync = () => {
    if (target === "production" && !window.confirm(copy.configProductionConfirm.replace("{name}", title))) return;
    auth.requireAuth(() => void (async () => {
      setSyncing(true); setError(null);
      try {
        const result = configId === "payment-packages" ? await window.getgo.syncPaymentPackages() : await window.getgo.syncPaymentEvents();
        toast.show({ title: copy.configSynced.replace("{name}", title).replace("{count}", String(result.count)), description: result.stateNote, variant: "success" });
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
      finally { setSyncing(false); }
    })());
  };
  // The access policy editor saves straight to Firebase with its own Save; the others edit local files, then sync.
  const actions = configId === "access-policy" ? undefined : <ui.ControlGroup>
    <ui.Button icon={<Plus />} disabled={!packages} onClick={() => setCreateRequest((value) => value + 1)}>{configId === "payment-packages" ? copy.configAddPackage : copy.configAddEvent}</ui.Button>
    <ui.Button variant="solid" color="primary" icon={<UploadCloud />} loading={syncing} disabled={!packages} onClick={sync}>{copy.configSync}</ui.Button>
  </ui.ControlGroup>;
  return <section className="v2-job-page">
    <ui.PageHeader title={title} actions={actions} />
    {error && <ui.ErrorFrame message={error} />}
    {configId === "access-policy" ? <AccessPolicyManager locale={locale} />
      : !packages ? <ui.PageLoading label={copy.configLoading} />
      : configId === "payment-packages"
        ? <PaymentPackagesManager locale={locale} items={packages} onItemsChange={setPackages} createRequest={createRequest} onCreateRequestHandled={handled} />
        : <PaymentEventsManager locale={locale} packages={packages} createRequest={createRequest} onCreateRequestHandled={handled} />}
  </section>;
}
