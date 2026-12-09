// Only the documentation Worker. Preview/download traffic uses its own Worker.
export default {
  worker: {
    name: "zudo-case-docs",
    compatibilityDate: "2026-09-24",
    domains: ["zudo-case.zudolab.dev"],
    workersDev: false,
    previewUrls: true,
    assets: {
      htmlHandling: "auto-trailing-slash",
      notFoundHandling: "404-page",
    },
  },
};
