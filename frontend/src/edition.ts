declare const __SF_EDITION__: "local" | "web" | undefined;
declare const __SF_SITE_URL__: string | undefined;

export type EditionMode = "local" | "web";

export const EDITION: EditionMode =
  typeof __SF_EDITION__ !== "undefined" && __SF_EDITION__ === "web"
    ? "web"
    : "local";

export const IS_WEB = EDITION === "web";

export const SITE_URL =
  typeof __SF_SITE_URL__ !== "undefined" && __SF_SITE_URL__
    ? __SF_SITE_URL__
    : "https://jofeie-signalflow.pages.dev";

export const BRAND = {
  nameEn: "SignalFlow",
  nameZh: "信流",
  author: "Jofeie",
  xHandle: "@Jofeie",
  xUrl: "https://x.com/Jofeie",
  githubUrl: "https://github.com/hukexuan21/SignalFlow",
  authorGithubUrl: "https://github.com/hukexuan21",
  issuesUrl: "https://github.com/hukexuan21/SignalFlow/issues/new/choose",
} as const;

/**
 * Reserved architecture extension points for future monetization / multi-user
 * capabilities (auth, cross-device sync, newsletter, compliant sponsor slots).
 * Kept strictly inactive in the $0 static Web Edition.
 */
export interface EditionCapabilities {
  readonly edition: EditionMode;
  readonly supportsAuth: boolean;
  readonly supportsCloudSync: boolean;
  readonly supportsServerWrites: boolean;
  readonly supportsNewsletter: boolean;
  readonly supportsSponsorSlots: boolean;
}

export const CAPABILITIES: EditionCapabilities = IS_WEB
  ? {
      edition: "web",
      supportsAuth: false,
      supportsCloudSync: false,
      supportsServerWrites: false,
      supportsNewsletter: false,
      supportsSponsorSlots: false,
    }
  : {
      edition: "local",
      supportsAuth: false,
      supportsCloudSync: true,
      supportsServerWrites: true,
      supportsNewsletter: false,
      supportsSponsorSlots: false,
    };
