export interface QuizSourceExtractImage {
  id: string;
  page: number;
  asset: string;
  width?: number;
  height?: number;
  sha256?: string;
  displayWidth?: number;
  displayHeight?: number;
  sourceElementIds?: string[];
}

export interface QuizSourceExtraction {
  sourceSha256: string;
  summary: { pages: number; text: number; images: number };
  images: QuizSourceExtractImage[];
}

declare module "./models.js" {
  interface DesktopApi {
    listQuizPickerAssets(manifestPath: string): Promise<QuizSourceExtractImage[]>;
    copyQuizPickerAsset(sourceManifest: string, destinationManifest: string, reference: string): Promise<{ reference: string; preview: string }>;
    ensureQuizSourceExtraction(manifestPath: string): Promise<QuizSourceExtraction>;
    readQuizSourceExtractImage(manifestPath: string, asset: string): Promise<string>;
    replaceQuizAssetFromSourceExtract(
      manifestPath: string,
      targetReference: string,
      asset: string,
      sourceManifestPath?: string,
    ): Promise<{ preview: string }>;
    addQuizAssetFromSourceExtract(
      manifestPath: string,
      asset: string,
      sourceManifestPath?: string,
    ): Promise<{ reference: string; preview: string }>;
  }
}
