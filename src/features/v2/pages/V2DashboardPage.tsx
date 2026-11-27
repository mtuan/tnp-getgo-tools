import { Apple, ArrowRight, Code2, Library, Rocket, Smartphone } from "lucide-react";
import type { AppSettings } from "../../../shared/domain/models";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

export function V2DashboardPage({
  locale,
  onNavigate,
}: {
  locale: AppSettings["locale"];
  onNavigate(route: string): void;
}) {
  const copy = (locale === "vi" ? vi : en).v2Dashboard;
  const action = (route: string, label: string) => <ui.Button
    variant="solid"
    color="primary"
    icon={<ArrowRight size={16} />}
    onClick={() => onNavigate(route)}
  >{label}</ui.Button>;
  return <section className="v2-dashboard">
    <ui.PageHeader
      eyebrow={copy.eyebrow}
      title={copy.title}
      description={copy.description}
    />
    <div className="v2-dashboard-grid">
      <ui.Panel title={<><Code2 size={19} />{copy.development}</>} description={copy.developmentDescription}>
        <ui.PanelBody className="v2-dashboard-actions">
          {action("/v2/local", copy.openDevelopment)}
          {action("/v2/environments/development", copy.openStaging)}
          {action("/v2/environments/production", copy.openProduction)}
        </ui.PanelBody>
      </ui.Panel>
      <ui.Panel title={<><Rocket size={19} />{copy.environments}</>} description={copy.topicsDescription}>
        <ui.PanelBody className="v2-dashboard-actions">
          {action("/v2/environments/development", copy.development)}
          {action("/v2/environments/production", copy.production)}
        </ui.PanelBody>
      </ui.Panel>
      <ui.Panel className="v2-dashboard-wide" title={<><Library size={19} />{copy.topics}</>} description={copy.topicsDescription}>
        <ui.PanelBody className="v2-dashboard-actions">
          {action("/v2/topics", copy.manageTopics)}
        </ui.PanelBody>
      </ui.Panel>
      <ui.Panel title={<><Apple size={19} />{copy.ios}</>} description={copy.iosDescription}>
        <ui.PanelBody>{action("/v2/ios", copy.openIos)}</ui.PanelBody>
      </ui.Panel>
      <ui.Panel title={<><Smartphone size={19} />{copy.android}</>} description={copy.androidDescription}>
        <ui.PanelBody>{action("/v2/android", copy.openAndroid)}</ui.PanelBody>
      </ui.Panel>
    </div>
  </section>;
}
