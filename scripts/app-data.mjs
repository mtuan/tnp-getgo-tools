import { homedir } from "node:os"
import path from "node:path"

/** The folder Electron uses as userData for GetGo Tools. */
export const toolsApplicationData = path.join({
  darwin: path.join(homedir(), "Library", "Application Support"),
  win32: process.env.APPDATA ?? path.join(homedir(), "AppData", "Roaming"),
}[process.platform] ?? process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"), "GetGo Tools")
