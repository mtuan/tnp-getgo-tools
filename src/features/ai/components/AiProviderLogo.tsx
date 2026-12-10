import type { CSSProperties } from "react";
import type { AiCliProviderId } from "../../../shared/domain/ai-cli-provider";

// Public renderer assets resolve against the page, so they work in dev and in the packaged app.
const logoUrls: Record<AiCliProviderId, string> = { codex: "url(./icons/codex.png)", "claude-code": "url(./icons/claude-code.png)" };

/** The provider's own logo, sized like a Lucide icon so it fits menus and buttons. */
// Inline so the relative URL resolves against the page rather than the stylesheet.
const logoStyle = (provider: AiCliProviderId): CSSProperties => provider === "codex"
  ? { backgroundImage: logoUrls[provider] }
  : { WebkitMaskImage: logoUrls[provider], maskImage: logoUrls[provider] };

export function AiProviderLogo({ provider, className = "" }: { provider: AiCliProviderId; className?: string }) {
  return <span className={`ai-provider-logo ai-provider-logo-${provider} ${className}`.trim()} aria-hidden="true"
    style={logoStyle(provider)} />;
}

export const CodexLogo = ({ className }: { className?: string }) => <AiProviderLogo provider="codex" className={className} />;
export const ClaudeCodeLogo = ({ className }: { className?: string }) => <AiProviderLogo provider="claude-code" className={className} />;
