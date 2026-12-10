import type { AiCliProviderId } from "../../../shared/domain/ai-cli-provider.js";
import { aiCliProviderLabels } from "../../../shared/domain/ai-cli-provider.js";
import type { BackgroundJobLog } from "../../../shared/domain/models.js";
import { CliAiProviderRouter, type CliAiProvider, type CliAiProviderEvent } from "./cli-ai-provider.js";
import { LocalAiService, type LocalAiConfiguration } from "./local-ai.js";

type ProviderTrackedJob = { aiProviders?: AiCliProviderId[]; logs?: BackgroundJobLog[] };

/** Records which CLI provider ran a job, and logs an automatic switch when a provider was out of service. */
export function recordJobCliProvider(job: ProviderTrackedJob, event: CliAiProviderEvent, persist: () => Promise<void>) {
  const providers = job.aiProviders ??= [];
  if (!providers.includes(event.provider)) providers.push(event.provider);
  if (event.switchedFrom) (job.logs ??= []).push({
    timestamp: new Date().toISOString(),
    stream: "system",
    message: `${aiCliProviderLabels[event.switchedFrom]} is unavailable (${event.reason ?? "service error"}). Switched to ${aiCliProviderLabels[event.provider]}.`,
  });
  void persist().catch(cause => console.error("Could not save the AI provider used by a job", cause));
}

/** Creates the AI services for one job run, all reporting the provider they use back to that job. */
export function createJobAiRuntime(job: ProviderTrackedJob, configuration: LocalAiConfiguration, persist: () => Promise<void>) {
  job.aiProviders = undefined;
  const onCliProvider = (event: CliAiProviderEvent) => recordJobCliProvider(job, event, persist);
  const service = new LocalAiService({ ...configuration, onCliProvider });
  const providers = new Set<CliAiProvider>();
  const createCliProvider = () => {
    const provider = new CliAiProviderRouter(configuration.workspacePath ?? process.cwd(), {
      preference: configuration.cliProvider, onProvider: onCliProvider,
    });
    providers.add(provider);
    return provider;
  };
  const cancel = () => {
    service.cancelDynamicQuestionAi();
    for (const provider of providers) provider.cancel();
  };
  return { service, createCliProvider, cancel };
}
