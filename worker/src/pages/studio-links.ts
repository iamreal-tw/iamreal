// The gallery always links to the published guidelines. Registration follows
// the site (design/copy/test-site.md).
export const studioLinks = (testLog: boolean) => ({
  signUp: testLog ? "https://test-studio.iamreal.tw/signup" : "https://studio.iamreal.tw/signup",
  guidelines: "https://studio.iamreal.tw/guidelines",
});
