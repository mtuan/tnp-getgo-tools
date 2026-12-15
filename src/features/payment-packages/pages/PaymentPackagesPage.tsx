import { useEffect, useMemo, useState } from "react";
import { Plus, RefreshCw } from "lucide-react";
import type { AppSettings, PaymentEvent, PaymentPackage } from "../../../shared/domain/models";
import { useAuth } from "../../authentication/components/AuthContext";
import * as ui from "../../../shared/ui";
import { PaymentPackagesPreview } from "../components/PaymentPackagesPreview";
import { PaymentEventsManager } from "../components/PaymentEventsManager";
import { PaymentPackagesManager } from "../components/PaymentPackagesManager";
import { VietQrConfigurationPanel } from "../components/VietQrConfigurationPanel";
import { BillingOrdersPage } from "../../payment-orders/components/BillingOrdersPage";
import { PaymentReviewsPage } from "../../payment-orders/components/PaymentReviewsPage";
import type { GetGoAccessPolicy } from "../domain/access-policy";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";


type PaymentsTab = "packages" | "events" | "orders" | "reviews" | "preview" | "configuration";
const tabFromRoute = (route: string): PaymentsTab => {
  try { const value = new URL(route, "app://getgo").searchParams.get("tab"); return value === "preview" || value === "events" || value === "orders" || value === "reviews" || value === "configuration" || value === "sales" ? (value === "sales" ? "events" : value) : "packages"; }
  catch { return "packages"; }
};
const orderFromRoute = (route: string): string | null => {
  try { return new URL(route, "app://getgo").searchParams.get("order"); }
  catch { return null; }
};

export function PaymentPackagesPage({ locale, environment, initialRoute, onRouteChange }: { locale: AppSettings["locale"]; environment: AppSettings["environment"]; initialRoute: string; onRouteChange(route: string): void }) {
  const isVi = locale === "vi";
  const paymentCopy = (isVi ? vi : en).payments;
  const auth = useAuth();
  const toast = ui.useToast();
  const [items, setItems] = useState<PaymentPackage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<PaymentsTab>(() => tabFromRoute(initialRoute));
  const [selectedBillingOrderId, setSelectedBillingOrderId] = useState<string | null>(() =>
    orderFromRoute(initialRoute),
  );
  const [previewLocale, setPreviewLocale] = useState<AppSettings["locale"]>(locale);
  const [previewEvents, setPreviewEvents] = useState<PaymentEvent[] | null>(null);
  const [previewAccessPolicy, setPreviewAccessPolicy] = useState<GetGoAccessPolicy | null>(null);
  const [previewSaleId, setPreviewSaleId] = useState("");
  const [previewPlatform, setPreviewPlatform] = useState<PaymentPackage["platform"]>("web");
  useEffect(() => {
    const nextTab = tabFromRoute(initialRoute);
    setTab(nextTab);
    setSelectedBillingOrderId(orderFromRoute(initialRoute));
  }, [initialRoute]);
  useEffect(() => {
    if (tab !== "preview" || (previewEvents !== null && previewAccessPolicy !== null)) return;
    void Promise.all([window.getgo.listPaymentEvents(), window.getgo.loadGetGoAccessPolicy()])
      .then(([events, accessPolicy]) => { setPreviewEvents(events); setPreviewAccessPolicy(accessPolicy); })
      .catch((error) => toast.show({ title: isVi ? "Không thể tải bản xem trước" : "Could not load preview", description: String(error), variant: "error" }));
  }, [isVi, previewAccessPolicy, previewEvents, tab, toast]);
  const [eventCreateRequest, setEventCreateRequest] = useState(0);
  const [packageCreateRequest, setPackageCreateRequest] = useState(0);
  const changeTab = (value: PaymentsTab) => {
    setTab(value);
    onRouteChange(`/payments?tab=${value}`);
  };
  const selectBillingOrder = (orderId: string | null) => {
    setSelectedBillingOrderId(orderId);
    onRouteChange(`/payments?tab=orders${orderId ? `&order=${encodeURIComponent(orderId)}` : ""}`);
  };
  const text = isVi ? { title: "Thanh toán", description: "Quản lý gói thành viên, sự kiện và đồng bộ với Firestore.", packages: "Gói", events: "Sự kiện", orders: "Đơn hàng", reviews: "Yêu cầu kiểm tra", preview: "Xem trước", configuration: "Cấu hình", add: "Thêm gói", addEvent: "Thêm sự kiện", sync: "Đồng bộ", name: "Tên", platform: "Nền tảng", storeProductId: "Mã sản phẩm cửa hàng", storeProductIdHelp: "Mã sản phẩm trong App Store Connect hoặc Google Play Console.", type: "Loại", info: "Thông tin", benefits: "Quyền lợi", benefitsHelp: "Mỗi dòng là một quyền lợi hiển thị trên gói.", price: "Giá", save: "Lưu", create: "Tạo", cancel: "Hủy" } : { title: "Payments", description: "Manage membership packages, events, and Firestore synchronization.", packages: "Packages", events: "Events", orders: "Orders", reviews: "Reviews", preview: "Preview", configuration: "Configuration", add: "Add package", addEvent: "Add event", sync: "Sync", name: "Name", platform: "Platform", storeProductId: "Store product ID", storeProductIdHelp: "The product ID in App Store Connect or Google Play Console.", type: "Type", info: "Information", benefits: "Benefits", benefitsHelp: "Enter one displayed benefit per line.", price: "Price", save: "Save", create: "Create", cancel: "Cancel" };
  useEffect(() => { void window.getgo.listPaymentPackages().then(setItems).catch((error) => toast.show({ title: text.title, description: String(error), variant: "error" })); }, []);
  const sync = () => auth.requireAuth(async () => { setBusy(true); try { const result = await window.getgo.syncPaymentPackages(); toast.show({ title: isVi ? "Đã đồng bộ" : "Packages synchronized", description: `${result.count} ${isVi ? "gói" : "packages"} · ${paymentCopy.environments[environment]}`, variant: "success" }); } catch (error) { toast.show({ title: isVi ? "Đồng bộ thất bại" : "Sync failed", description: String(error), variant: "error" }); } finally { setBusy(false); } });
  const syncEvents = () => auth.requireAuth(async () => { setBusy(true); try { const result = await window.getgo.syncPaymentEvents(); const stores = result.nativeOffers.apple + result.nativeOffers.google; const details = [`${result.count} ${isVi ? "sự kiện" : "events"}`, `${stores} ${isVi ? "ưu đãi cửa hàng" : "store offers"}`, paymentCopy.environments[environment], ...result.nativeOffers.skipped].join(" · "); toast.show({ title: isVi ? "Đã đồng bộ sự kiện" : "Events synchronized", description: details, variant: result.nativeOffers.skipped.length ? "info" : "success" }); } catch (error) { toast.show({ title: isVi ? "Đồng bộ thất bại" : "Sync failed", description: String(error), variant: "error" }); } finally { setBusy(false); } });
  const previewSaleOptions = useMemo(() => [
    { value: "", label: previewLocale === "vi" ? "Không áp dụng khuyến mãi" : "No sale event" },
    ...(previewEvents ?? []).filter((event): event is Extract<PaymentEvent, { type: "sale" }> => event.type === "sale" && event.targetEnvironments.includes(environment)).map((sale) => ({
      value: sale.id,
      label: `${sale.name[previewLocale]} · -${sale.discountPercent}%${sale.enabled ? "" : ` (${previewLocale === "vi" ? "đã tắt" : "disabled"})`}`,
    })),
  ], [environment, previewEvents, previewLocale]);
  const previewSale = previewEvents?.find((event): event is Extract<PaymentEvent, { type: "sale" }> => event.id === previewSaleId && event.type === "sale");
  const syncLabel = paymentCopy.syncTo.replace("{environment}", paymentCopy.environments[environment]);
  const actions = tab === "packages" ? <ui.ActionMenu label={paymentCopy.actions} variant="primary" disabled={busy} items={[
    { id: "add-package", label: text.add, icon: Plus, onSelect: () => setPackageCreateRequest((value) => value + 1) },
    { id: "sync-packages", label: syncLabel, icon: RefreshCw, onSelect: sync },
  ]} /> : tab === "events" ? <ui.ActionMenu label={paymentCopy.actions} variant="primary" disabled={busy} items={[
    { id: "add-event", label: text.addEvent, icon: Plus, onSelect: () => setEventCreateRequest((value) => value + 1) },
    { id: "sync-events", label: syncLabel, icon: RefreshCw, onSelect: syncEvents },
  ]} /> : undefined;
  if (items === null) return <ui.PageLoading label={isVi ? "Đang tải trang" : "Loading page"} />;
  return <section><ui.PageHeader eyebrow="Billing" title={text.title} actions={actions} />
    <ui.Tabs<PaymentsTab> className="contest-detail-tabs" items={[{ id: "packages", label: text.packages }, { id: "events", label: text.events }, { id: "orders", label: text.orders }, { id: "reviews", label: text.reviews }, { id: "preview", label: text.preview }, { id: "configuration", label: text.configuration }]} value={tab} onChange={changeTab} ariaLabel={text.title} variant="underline" />
    <ui.TabPanels<PaymentsTab> value={tab} items={[
      { id: "packages", content: <PaymentPackagesManager locale={locale} items={items} onItemsChange={setItems} createRequest={packageCreateRequest} onCreateRequestHandled={() => setPackageCreateRequest(0)} /> },
      { id: "events", content: <PaymentEventsManager locale={locale} packages={items} createRequest={eventCreateRequest} onCreateRequestHandled={() => setEventCreateRequest(0)} /> },
      { id: "orders", content: <BillingOrdersPage locale={locale} selectedOrderId={selectedBillingOrderId} onSelectedOrderChange={selectBillingOrder} /> },
      { id: "reviews", content: <PaymentReviewsPage locale={locale} /> },
      { id: "preview", content: previewEvents === null || previewAccessPolicy === null ? <ui.PageLoading label={isVi ? "Đang tải bản xem trước" : "Loading preview"} /> : <div className="payment-package-preview-section"><div className="payment-package-preview-toolbar"><ui.Select value={previewSaleId} options={previewSaleOptions} onValueChange={setPreviewSaleId} /><ui.SegmentedControl value={previewPlatform} options={[{ value: "web", label: "Web" }, { value: "ios", label: "iOS" }, { value: "android", label: "Android" }]} ariaLabel={text.platform} onValueChange={(value) => setPreviewPlatform(value as PaymentPackage["platform"])} /><ui.SegmentedControl value={previewLocale} options={[{ value: "vi", label: "Tiếng Việt" }, { value: "en", label: "English" }]} ariaLabel={isVi ? "Ngôn ngữ xem trước" : "Preview language"} onValueChange={(value) => setPreviewLocale(value as AppSettings["locale"])} /></div><PaymentPackagesPreview items={items.filter(item => item.platform === previewPlatform && item.targetEnvironments.includes(environment))} locale={previewLocale} sale={previewSale} accessPolicy={previewAccessPolicy} /></div> },
      { id: "configuration", content: <VietQrConfigurationPanel locale={locale} environment={environment} /> },
    ]} />
  </section>;
}
