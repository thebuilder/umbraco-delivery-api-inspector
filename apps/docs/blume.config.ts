import { docsTheme, packageSoftware } from "@thebuilder/umbraco-docs";
import { pageflock } from "@thebuilder/umbraco-docs/analytics";
import { docsHeader } from "@thebuilder/umbraco-docs/header";
import { defineConfig } from "blume";
import { vercel } from "blume/analytics";
import { custom, filesystem } from "blume/sources";
import { githubReleaseChangelogSource } from "./sources/github-releases";
import { inspectorPackage } from "./umbraco-package";

export default defineConfig({
  title: inspectorPackage.name,
  description: inspectorPackage.summary,
  logo: {
    image: "/logo-mark.svg",
    text: "Delivery API Inspector",
  },
  github: {
    owner: "thebuilder",
    repo: "umbraco-delivery-api-inspector",
    dir: "apps/docs",
  },
  content: {
    sources: [
      filesystem({ root: "content" }),
      // GitHub Releases are the changelog, as RELEASE.md says, so the notes are written once.
      custom(
        githubReleaseChangelogSource({
          owner: "thebuilder",
          repo: "umbraco-delivery-api-inspector",
        }),
      ),
    ],
  },
  navigation: {
    // A custom landing page owns "/", so the Docs tab links to the overview
    // while keeping path "/" to stay highlighted across every docs route.
    tabs: [
      { label: "Docs", path: "/", href: "/overview" },
      { label: "Changelog", path: "/changelog", href: "/changelog" },
    ],
  },
  deployment: {
    site: "https://delivery-api-inspector.thebuilder.dk",
  },
  seo: {
    // Package-owned cards are generated into public/og before Blume builds.
    // Disable Blume's generated /og routes so it cannot overwrite them.
    og: { enabled: false },
    // Paints the empty page dark in dark mode while the styles load, instead of white.
    metatags: { "color-scheme": "light dark" },
    // Tells search engines and AI agents what the package is, what it needs and where to get it.
    software: packageSoftware(inspectorPackage),
  },
  analytics: [vercel(), pageflock("delivery-api-inspector-thebuilder-dk")],
  integrations: [docsHeader()],
  // The docs family's shared accent and fonts, so every package site looks alike.
  theme: { ...docsTheme },
  agents: {
    llmsTxt: true,
  },
});
