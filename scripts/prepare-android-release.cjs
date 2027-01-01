const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const semver = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function nextTag(base, tags) {
  const versions = [`v${base}`, ...tags].filter((tag) => semver.test(tag));
  if (!semver.test(`v${base}`)) throw new Error("Expected major.minor.patch in app.json");
  const latest = versions.sort((a, b) => a.localeCompare(b, "en", { numeric: true })).pop();
  const [, major, minor, patch] = latest.match(semver);
  return `v${major}.${minor}.${Number(patch) + 1}`;
}

function prepare() {
  const app = JSON.parse(fs.readFileSync("app.json", "utf8"));
  const tags = git("tag", "--list").split("\n");
  const tag = process.env.GITHUB_REF_TYPE === "tag"
    ? process.env.GITHUB_REF_NAME
    : nextTag(app.expo.version, tags);
  if (!semver.test(tag)) throw new Error("Expected a release tag like v1.2.3");

  const versionCode = Number(process.env.GITHUB_RUN_NUMBER) + 1;
  if (!Number.isSafeInteger(versionCode) || versionCode < 2) throw new Error("Invalid build number");
  // Only modify the runner checkout, before Expo generates the native project.
  app.expo.version = tag.slice(1);
  app.expo.android.versionCode = versionCode;
  fs.writeFileSync("app.json", JSON.stringify(app, null, 2) + "\n");

  const previous = git("tag", "--merged", "HEAD", "--sort=-version:refname")
    .split("\n").find((name) => name !== tag && semver.test(name));
  const baseline = previous || (tags.includes("apk-latest") ? "apk-latest" : null);
  const custom = `.github/release-notes/${tag}.md`;
  let notes;
  if (fs.existsSync(custom)) {
    notes = fs.readFileSync(custom, "utf8").trim();
  } else {
    const subjects = git("log", "--no-merges", "--format=%s", baseline ? `${baseline}..HEAD` : "HEAD");
    const changes = [...new Set(subjects.split("\n").filter(Boolean))];
    notes = "## 本次更新\n\n" + (changes.length
      ? changes.map((subject) => `- ${subject}`).join("\n")
      : "- 重新打包，代码未变更。");
  }
  if (baseline) {
    notes += `\n\n[查看完整变更](${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/compare/${baseline}...${tag})`;
  }
  fs.writeFileSync("release-notes.md", notes + "\n");
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `tag=${tag}\n`);
  console.log(`Android ${tag} (versionCode ${versionCode})\n${notes}`);
}

if (require.main === module) prepare();
module.exports = { nextTag };
