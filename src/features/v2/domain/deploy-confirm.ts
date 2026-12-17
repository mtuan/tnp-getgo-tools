import type { WebDeploymentTarget } from "../../../shared/domain/models.js";
import { environmentShortName } from "../../../shared/domain/environments.js";

/**
 * Every deploy and sync asks first. Prod keeps its own stronger warning; Dev and Staging get a plain question
 * naming the environment. Returns whether to go on.
 */
export function confirmDeploy(target: WebDeploymentTarget, productionText: string, otherText: string) {
  return window.confirm(target === "production" ? productionText : otherText.replace("{environment}", environmentShortName(target)));
}

/** The main deploy button: the safe primary colour on Dev and Staging, an alarming one on Prod. */
export const deployButtonColor = (target: WebDeploymentTarget) => target === "production" ? "danger" as const : "primary" as const;
