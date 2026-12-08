import { z } from "zod";

export const contentV3FolderManifestSchema = z.object({
  schemaVersion: z.literal(1),
  type: z.enum(["topic", "quiz"]),
  fields: z.record(z.string(), z.unknown()),
  configuration: z.record(z.string(), z.unknown()).default({}),
});

export type ContentV3FolderManifest = z.infer<typeof contentV3FolderManifestSchema>;

export function folderManifest(type: ContentV3FolderManifest["type"], fields: Record<string, unknown>, configuration: Record<string, unknown> = {}): ContentV3FolderManifest {
  return { schemaVersion: 1, type, fields, configuration };
}

export function isFolderManifest(value: unknown): value is ContentV3FolderManifest {
  return contentV3FolderManifestSchema.safeParse(value).success;
}
