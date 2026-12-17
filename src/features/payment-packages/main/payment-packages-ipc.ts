import { promises as fs } from "node:fs";
import path from "node:path";
import type { IpcMain } from "electron";
import { paymentPackagesSchema, publishablePaymentPackagesSchema } from "../domain/payment-package.js";
import { paymentEventsSchema, publishablePaymentEventsSchema } from "../domain/payment-event.js";
import { FirestorePublishingService } from "../../topics/main/firestore-publishing.js";
import { parseEnvironmentTarget } from "../../../shared/domain/environments.js";
import { assertRepositoryContentSafe, warnForRepositoryContent } from "../../content-safety/repository/content-safety-repository.js";
import { GetGoAccessPolicyService } from "./access-policy-service.js";
import type { AppSettings, PaymentEvent, PaymentPackage } from "../../../shared/domain/models.js";
import type { VietQrConfigurationInput, VietQrRuntimeStatus } from "../../../shared/domain/models.js";
import type { FirebaseAuthService } from "../../authentication/main/firebase-auth.js";
import type { FullReleaseJobManager } from "../../deployment/main/full-release-jobs.js";
import { paymentEventsForEnvironment, paymentPackagesForEnvironment } from "../domain/payment-environment.js";
import { syncNativeStoreOffers } from "./native-store-offers.js";
import { ConfigDeployState, configHash } from "./config-deploy-state.js";

const filePath = (root: string) => path.join(root, "content-v2", "payment-packages.json");
const eventsFilePath = (root: string) => path.join(root, "content-v2", "payment-events.json");
const legacySalesFilePath = (root: string) => path.join(root, "content-v2", "payment-sales.json");
function expandNativeSaleTargets(events: PaymentEvent[], packages: PaymentPackage[]): PaymentEvent[] {
  return events.map(event => {
    if (event.type !== "sale") return event;
    const selectedTypes = new Set(packages.filter(item => event.targets.packageIds.includes(item.id)).map(item => item.type));
    const nativeIds = packages.filter(item => item.platform !== "web" && selectedTypes.has(item.type)).map(item => item.id);
    return { ...event, targets: { ...event.targets, packageIds: [...new Set([...event.targets.packageIds, ...nativeIds])] } };
  });
}
async function load(root: string) {
  try { return paymentPackagesSchema.parse(JSON.parse(await fs.readFile(filePath(root), "utf8"))); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}
async function save(root: string, value: unknown) {
  const packages = paymentPackagesSchema.parse(value);
  await warnForRepositoryContent(root, "content-v2/payment-packages.json", packages);
  await fs.mkdir(path.dirname(filePath(root)), { recursive: true });
  await fs.writeFile(filePath(root), `${JSON.stringify(packages, null, 2)}\n`, "utf8");
  return packages;
}
/** What a sync publishes to one environment: that environment's packages, and its events with native sale targets added. */
function targetedPackages(packages: PaymentPackage[], environment: AppSettings["environment"]) {
  return paymentPackagesForEnvironment(publishablePaymentPackagesSchema.parse(packages), environment);
}
function targetedEvents(events: PaymentEvent[], packages: PaymentPackage[], environment: AppSettings["environment"]) {
  const expanded = expandNativeSaleTargets(events.filter(item => item.targetEnvironments.includes(environment)),
    packages.filter(item => item.targetEnvironments.includes(environment)));
  return { expanded, published: paymentEventsForEnvironment(publishablePaymentEventsSchema.parse(expanded), environment) };
}

export function registerPaymentPackagesIpc(ipcMain: IpcMain, dependencies: { repositoryRoot(): Promise<string>; publishing: FirestorePublishingService; accessPolicy: GetGoAccessPolicyService; targetEnvironment(): Promise<AppSettings["environment"]>; firebaseAuth: FirebaseAuthService; releases: FullReleaseJobManager; toolsRoot: string }) {
  const deployState = new ConfigDeployState(dependencies.toolsRoot);
  // An environment page names its environment, and its sync goes there whatever Tools is set to; without one (the
  // older pages) it is the environment Tools is set to.
  const environmentOf = async (value: unknown) => value === undefined || value === null ? dependencies.targetEnvironment() : parseEnvironmentTarget(value);
  const publishingFor = async (value: unknown) => value === undefined || value === null
    ? dependencies.publishing : new FirestorePublishingService(dependencies.firebaseAuth.forEnvironment(parseEnvironmentTarget(value)));
  ipcMain.handle("payment-packages:list", async () => load(await dependencies.repositoryRoot()));
  ipcMain.handle("payment-packages:save", async (_event, value: unknown) => save(await dependencies.repositoryRoot(), value));
  ipcMain.handle("payment-packages:sync", async (_event, target: unknown) => {
    const packages = await load(await dependencies.repositoryRoot());
    await assertRepositoryContentSafe(await dependencies.repositoryRoot(), "Payment packages", packages);
    const environment = await environmentOf(target);
    const targeted = targetedPackages(packages, environment);
    await (await publishingFor(target)).publishPaymentPackages(targeted);
    const stateNote = await deployState.record(environment, "paymentPackages", configHash(targeted), targeted.length);
    return { count: targeted.length, syncedAt: new Date().toISOString(), ...(stateNote ? { stateNote } : {}) };
  });
  // Local configurations against what the signed-in environment last received, from the deploy state in git.
  ipcMain.handle("config-deploy:state", async (_event, target: unknown) => {
    const root = await dependencies.repositoryRoot();
    const environment = await environmentOf(target);
    const [packages, events, deployed] = await Promise.all([load(root), loadEvents(root), deployState.read(environment)]);
    const localPackages = targetedPackages(packages, environment);
    const localEvents = targetedEvents(events, packages, environment).published;
    return {
      environment,
      items: [
        { id: "paymentPackages" as const, count: localPackages.length, localHash: configHash(localPackages), deployed: deployed.paymentPackages ?? null },
        { id: "paymentEvents" as const, count: localEvents.length, localHash: configHash(localEvents), deployed: deployed.paymentEvents ?? null },
      ],
    };
  });
  const authFor = (target: unknown) => target == null ? dependencies.firebaseAuth : dependencies.firebaseAuth.forEnvironment(parseEnvironmentTarget(target));
  const runtimeStatus = async (target?: unknown): Promise<VietQrRuntimeStatus> => {
    const { response } = await authFor(target).firestoreRequest("/getgo-config/payment-runtime");
    if (response.status === 404) return { enabled: false, configuredAt: null, configuredBy: null, environment: null, bankAccountLast4: null };
    const payload = await response.json().catch(() => ({})) as { fields?: Record<string, { mapValue?: { fields?: Record<string, { booleanValue?: boolean; stringValue?: string }> } }> };
    if (!response.ok) throw new Error(`Could not load VietQR runtime status (HTTP ${response.status}).`);
    const fields = payload.fields?.vietqr?.mapValue?.fields ?? {};
    return {
      enabled: fields.enabled?.booleanValue === true,
      configuredAt: fields.configuredAt?.stringValue ?? null,
      configuredBy: fields.configuredBy?.stringValue ?? null,
      environment: fields.environment?.stringValue === "production" ? "production" : fields.environment?.stringValue === "sandbox" ? "sandbox" : null,
      bankAccountLast4: fields.bankAccountLast4?.stringValue ?? null,
    };
  };
  const writeRuntimeStatus = async (status: VietQrRuntimeStatus, target?: unknown) => {
    const { response } = await authFor(target).firestoreRequest("/getgo-config/payment-runtime?updateMask.fieldPaths=vietqr", {
      method: "PATCH",
      body: JSON.stringify({ fields: { vietqr: { mapValue: { fields: {
        enabled: { booleanValue: status.enabled },
        configuredAt: status.configuredAt ? { stringValue: status.configuredAt } : { nullValue: null },
        configuredBy: status.configuredBy ? { stringValue: status.configuredBy } : { nullValue: null },
        environment: status.environment ? { stringValue: status.environment } : { nullValue: null },
        bankAccountLast4: status.bankAccountLast4 ? { stringValue: status.bankAccountLast4 } : { nullValue: null },
      } } } } }),
    });
    if (!response.ok) throw new Error(`Could not update VietQR runtime status (HTTP ${response.status}).`);
    return status;
  };
  ipcMain.handle("vietqr-runtime:status", (_event, target: unknown) => runtimeStatus(target));
  ipcMain.handle("vietqr-runtime:configure", async (_event, value: unknown, target: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid VietQR configuration.");
    const input = value as VietQrConfigurationInput;
    const environment = await environmentOf(target);
    const result = await dependencies.releases.configureVietQr(environment, input);
    const auth = await authFor(target).authorizationContext();
    return writeRuntimeStatus({ enabled: true, configuredAt: new Date().toISOString(), configuredBy: auth.email, environment: result.environment, bankAccountLast4: result.bankAccountLast4 }, target);
  });
  ipcMain.handle("vietqr-runtime:disable", async (_event, target: unknown) => {
    const current = await runtimeStatus(target);
    return writeRuntimeStatus({ ...current, enabled: false }, target);
  });
  const accessPolicyFor = (target: unknown) => target == null ? dependencies.accessPolicy : new GetGoAccessPolicyService(authFor(target));
  ipcMain.handle("getgo-access-policy:load", (_event, target: unknown) => accessPolicyFor(target).load());
  ipcMain.handle("getgo-access-policy:save", (_event, value: unknown, target: unknown) => accessPolicyFor(target).save(value));
  const loadEvents = async (root: string) => {
    try { return paymentEventsSchema.parse(JSON.parse(await fs.readFile(eventsFilePath(root), "utf8"))); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      try {
        const legacy = JSON.parse(await fs.readFile(legacySalesFilePath(root), "utf8")) as Array<Record<string, unknown>>;
        return paymentEventsSchema.parse(legacy.map(({ packageIds, ...sale }) => ({ ...sale, type: "sale", targets: { packageIds } })));
      } catch (legacyError) {
        if ((legacyError as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw legacyError;
      }
    }
  };
  ipcMain.handle("payment-events:list", async () => loadEvents(await dependencies.repositoryRoot()));
  ipcMain.handle("payment-events:save", async (_event, value: unknown) => {
    const events = paymentEventsSchema.parse(value);
    const root = await dependencies.repositoryRoot();
    await warnForRepositoryContent(root, "content-v2/payment-events.json", events);
    const target = eventsFilePath(root);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, `${JSON.stringify(events, null, 2)}\n`, "utf8");
    return events;
  });
  ipcMain.handle("payment-events:sync", async (_event, target: unknown) => {
    const root = await dependencies.repositoryRoot();
    const events = await loadEvents(root);
    await assertRepositoryContentSafe(root, "Payment events", events);
    const environment = await environmentOf(target);
    const allPackages = await load(root);
    const environmentPackages = allPackages.filter(item => item.targetEnvironments.includes(environment));
    const { expanded, published: targeted } = targetedEvents(events, allPackages, environment);
    await (await publishingFor(target)).publishPaymentEvents(targeted as Array<Record<string, unknown>>);
    const nativeOffers = environment === "production"
      ? await syncNativeStoreOffers(expanded, environmentPackages)
      : { apple: 0, google: 0, skipped: [] };
    const stateNote = await deployState.record(environment, "paymentEvents", configHash(targeted), targeted.length);
    return { count: targeted.length, syncedAt: new Date().toISOString(), nativeOffers, ...(stateNote ? { stateNote } : {}) };
  });
}
