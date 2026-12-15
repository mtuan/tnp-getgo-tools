import type { IpcMain } from "electron";
import type { FirebaseAuthService } from "./firebase-auth.js";

const environments = new Set(["development", "staging", "production"]);
/** An optional environment to sign in to instead of the one Tools is set to (the Dev and Prod pages pass theirs). */
function environmentArgument(value: unknown) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !environments.has(value)) throw new Error("Unknown Firebase environment.");
  return value as "development" | "staging" | "production";
}

export function registerAuthIpc(ipcMain: IpcMain, auth: FirebaseAuthService) {
  ipcMain.handle("auth:state", (_event, environment: unknown) => auth.state(environmentArgument(environment)));
  ipcMain.handle("environment:readiness", () => auth.checkReadiness());
  ipcMain.handle("auth:sign-in", (_event, email: unknown, password: unknown, environment: unknown) => {
    if (typeof email !== "string" || typeof password !== "string" || !email.includes("@") || password.length < 1)
      throw new Error("Enter a valid email and password.");
    return auth.signIn(email.trim(), password, environmentArgument(environment));
  });
  ipcMain.handle("auth:sign-out", () => auth.signOut());
  ipcMain.handle("auth:change-password", (_event, password: unknown) => {
    if (typeof password !== "string" || password.length < 8 || password.length > 256)
      throw new Error("Password must contain at least 8 characters.");
    return auth.changePassword(password);
  });
  ipcMain.handle("auth:provider", (_event, provider: unknown, environment: unknown) => {
    if (!(provider === "google" || provider === "facebook" || provider === "apple")) throw new Error("Unsupported sign-in provider.");
    return auth.signInWithProvider(provider, environmentArgument(environment));
  });
}
