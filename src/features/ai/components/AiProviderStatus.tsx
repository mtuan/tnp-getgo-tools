import { useState } from "react";
import { LogIn } from "lucide-react";
import { aiCliProviderLabels, aiCliProvidersLabel, type AiCliProviderId } from "../../../shared/domain/ai-cli-provider";
import { aiProviderFailureSentence, classifyAiProviderFailure } from "../../../shared/domain/ai-provider-failure";
import * as ui from "../../../shared/ui";
import en from "../../../shared/localization/en.json";
import vi from "../../../shared/localization/vi.json";

type Locale = "en" | "vi";
const providerCopy = (locale: Locale) => (locale === "vi" ? vi : en).aiProvider;
const dateLocale = (locale: Locale) => locale === "vi" ? "vi-VN" : "en-US";

/** "Using Claude Code" while a job runs; shows both names after an automatic switch. */
export function AiProviderInUse({ locale, providers }: { locale: Locale; providers?: readonly AiCliProviderId[] }) {
  const label = aiCliProvidersLabel(providers);
  if (!label) return null;
  return <small className="question-ai-provider">{providerCopy(locale).running.replace("{provider}", label)}</small>;
}

/** A plain summary of a provider outage, or undefined for ordinary errors. Used by job lists. */
export function aiProviderFailureSummary(message: string | undefined, locale: Locale): string | undefined {
  const failures = classifyAiProviderFailure(message, dateLocale(locale));
  return failures?.map(failure => aiProviderFailureSentence(failure, providerCopy(locale))).join(" ");
}

function SignInButton({ locale, provider }: { locale: Locale; provider: AiCliProviderId }) {
  const copy = providerCopy(locale);
  const toast = ui.useToast();
  const [opening, setOpening] = useState(false);
  async function signIn() {
    setOpening(true);
    try {
      await window.getgo.signInAiProvider(provider);
      toast.show({ title: copy.signInOpened, description: copy.signInOpenedDescription });
    } catch (cause) {
      toast.show({ title: copy.signInFailed, description: cause instanceof Error ? cause.message : String(cause), variant: "error" });
    } finally {
      setOpening(false);
    }
  }
  return <ui.Button variant="secondary" icon={<LogIn />} loading={opening} onClick={() => void signIn()}>
    {copy.signIn.replace("{provider}", aiCliProviderLabels[provider])}
  </ui.Button>;
}

/** Explains why the AI could not run (usage limit, signed out, not installed) and offers sign-in where it helps. */
export function AiProviderFailureNotice({ locale, message }: { locale: Locale; message: string }) {
  const copy = providerCopy(locale);
  const failures = classifyAiProviderFailure(message, dateLocale(locale));
  if (!failures) return <ui.ErrorFrame message={message} detailsLabel={copy.details} />;
  const sentences = failures.map(failure => aiProviderFailureSentence(failure, copy));
  const summary = [...(failures.length > 1 ? [copy.noProvider] : []), ...sentences].join(" ");
  const signIns = [...new Set(failures.filter(failure => failure.kind === "signed-out" && failure.provider).map(failure => failure.provider!))];
  return <div className="ai-provider-failure">
    <ui.ErrorFrame message={`${summary}\n\n${message}`} copyValue={message} detailsLabel={copy.details} />
    {signIns.length > 0 && <ui.ControlGroup>
      {signIns.map(provider => <SignInButton key={provider} locale={locale} provider={provider} />)}
    </ui.ControlGroup>}
  </div>;
}

/** Renders an AI chat reply, turning provider outages into a clear notice with actions. */
export function AiReplyText({ locale, text }: { locale: Locale; text: string }) {
  return classifyAiProviderFailure(text) ? <AiProviderFailureNotice locale={locale} message={text} /> : <p>{text}</p>;
}
