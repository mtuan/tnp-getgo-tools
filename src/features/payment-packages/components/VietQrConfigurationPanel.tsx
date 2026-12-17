import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Power, Settings2, ShieldCheck } from "lucide-react";
import type { AppSettings, VietQrConfigurationInput, VietQrRuntimeStatus } from "../../../shared/domain/models";
import { useScopedAuth } from "../../authentication/components/AuthContext";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

const emptyConfiguration = (): VietQrConfigurationInput => ({
  apiBaseUrl: "",
  apiUsername: "",
  apiPassword: "",
  bankCode: "",
  bankAccount: "",
  userBankName: "",
  callbackUsername: "",
  callbackPassword: "",
  callbackSigningKey: "",
});

/**
 * VietQR bank transfers for one environment: its status as a banner, Set up / Replace / Disable, and the setup
 * dialog. Given a `title`, it renders the page header itself with those actions (V2 Dev and Prod pages).
 */
export function VietQrConfigurationPanel({ locale, environment, title }: { locale: AppSettings["locale"]; environment: AppSettings["environment"]; title?: string }) {
  const copy = (locale === "vi" ? vi : en).payments.vietqr;
  const environmentLabel = (locale === "vi" ? vi : en).payments.environments[environment];
  const auth = useScopedAuth();
  const toast = ui.useToast();
  const [status, setStatus] = useState<VietQrRuntimeStatus | null>(null);
  const [draft, setDraft] = useState<VietQrConfigurationInput | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => window.getgo.getVietQrRuntimeStatus(auth.target).then(setStatus).catch(error => toast.show({ title: copy.loadFailed, description: String(error), variant: "error" }));
  useEffect(() => { void load(); }, [environment]);
  const fields = useMemo<ui.FormSchema[]>(() => [
    { type: "url", name: "apiBaseUrl", label: copy.apiBaseUrl, required: true, placeholder: "https://..." },
    [{ type: "text", name: "apiUsername", label: copy.apiUsername, required: true, autoComplete: "off" }, { type: "password", name: "apiPassword", label: copy.apiPassword, required: true, autoComplete: "new-password" }],
    [{ type: "text", name: "bankCode", label: copy.bankCode, required: true }, { type: "text", name: "bankAccount", label: copy.bankAccount, required: true }],
    { type: "text", name: "userBankName", label: copy.userBankName, required: true },
    [{ type: "text", name: "callbackUsername", label: copy.callbackUsername, required: true, autoComplete: "off" }, { type: "password", name: "callbackPassword", label: copy.callbackPassword, required: true, autoComplete: "new-password" }],
    { type: "password", name: "callbackSigningKey", label: copy.callbackSigningKey, helper: copy.callbackSigningKeyHelp, required: true, autoComplete: "new-password" },
  ], [copy]);
  const configure = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    auth.requireAuth(async () => {
      setBusy(true);
      try {
        const next = await window.getgo.configureVietQrRuntime(draft, auth.target);
        setStatus(next); setDraft(null);
        toast.show({ title: copy.activated, variant: "success" });
      } catch (error) { toast.show({ title: copy.setupFailed, description: String(error), variant: "error" }); }
      finally { setBusy(false); }
    });
  };
  const disable = () => auth.requireAuth(async () => {
    if (!window.confirm(copy.disableConfirm)) return;
    setBusy(true);
    try { setStatus(await window.getgo.disableVietQrRuntime(auth.target)); toast.show({ title: copy.disabled, variant: "success" }); }
    catch (error) { toast.show({ title: copy.disableFailed, description: String(error), variant: "error" }); }
    finally { setBusy(false); }
  });
  if (!status) return <>{title && <ui.PageHeader title={title} />}<ui.PageLoading label={copy.loading} /></>;
  const actions = <ui.ControlGroup>
    {status.enabled && <ui.Button variant="outline" color="danger" icon={<Power />} disabled={busy} onClick={disable}>{copy.disable}</ui.Button>}
    <ui.Button variant="solid" icon={<Settings2 />} disabled={busy} onClick={() => setDraft(emptyConfiguration())}>{status.configuredAt ? copy.replace : copy.setUp}</ui.Button>
  </ui.ControlGroup>;
  const configured = status.configuredAt
    ? ` ${copy.configuredAt.replace("{date}", new Date(status.configuredAt).toLocaleString(locale))}${status.bankAccountLast4 ? ` · •••• ${status.bankAccountLast4}` : ""}`
    : "";
  // No wrapping panel: the status is a banner, and the actions go in the page header when this is its own page.
  return <>
    {title && <ui.PageHeader title={title} actions={actions} />}
    <ui.Banner tone={status.enabled ? "success" : "warning"} action={title ? undefined : actions}>
      <strong>{environmentLabel}: {status.enabled ? copy.active : copy.inactive}.</strong> {status.enabled ? copy.activeDescription : copy.inactiveDescription}{configured}
    </ui.Banner>
    {draft && <ui.DialogFrame title={copy.dialogTitle} busy={busy} error={null} cancelLabel={copy.cancel} submitLabel={copy.validateAndActivate} onClose={() => !busy && setDraft(null)} onSubmit={configure}>
      <div className="release-deploy-note"><ShieldCheck size={18} /> {copy.securityNote}</div>
      <ui.Form fields={fields} values={{ ...draft }} onChange={(name, value) => setDraft(current => current ? { ...current, [name]: String(value ?? "") } : current)} />
    </ui.DialogFrame>}
  </>;
}
