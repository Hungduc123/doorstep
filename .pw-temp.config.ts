import base from "/Users/ducpham/Downloads/doorstep/playwright.config";
const root = "/Users/ducpham/Downloads/doorstep";
export default {
  ...base,
  testDir: `${root}/test/browser`,
  globalSetup: `${root}/test/browser/world.ts`,
  outputDir: "/private/tmp/claude-501/s/832820786193/scratchpad/pw-results",
  use: { ...base.use, trace: "off", screenshot: "only-on-failure", launchOptions: { executablePath: "/Users/ducpham/.cache/puppeteer/chrome-headless-shell/mac_arm-148.0.7778.97/chrome-headless-shell-mac-arm64/chrome-headless-shell" } },
  webServer: { ...(base.webServer as object), cwd: root },
};
