import { z } from "zod";

/**
 * What a Content V3 folder is and how the app shows it, kept in its manifest as `configuration.folder` and synced
 * to Firebase with the folder. A contest folder (such as IKMC) has a logo, rules and a website; the logo is an
 * image file next to the manifest.
 */
export const contentV3FolderMetadataSchema = z.object({
  kind: z.enum(["folder", "contest"]).default("folder"),
  /** File name of the logo image in the folder, e.g. "logo.png". */
  logo: z.string().regex(/^logo\.(png|jpe?g|webp|svg)$/u).optional(),
  rules: z.string().optional(),
  website: z.string().url().optional(),
});

export type ContentV3FolderMetadata = z.infer<typeof contentV3FolderMetadataSchema>;

/** The folder information editor's extra fields. `logo` is a data URI when a new image was picked. */
export interface ContentV3FolderMetadataInput {
  kind: "folder" | "contest";
  logo: string | null;
  rules: string;
  website: string;
}
