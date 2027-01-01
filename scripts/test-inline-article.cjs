const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

// 直接编译当前源码；只替换 React Native 的图片测量与 URL 环境依赖。
const cache = new Map();
let measurements = 0;
function load(relative) {
  const filename = path.resolve(__dirname, "..", relative + ".ts");
  if (cache.has(filename)) return cache.get(filename).exports;
  const module = { exports: {} };
  cache.set(filename, module);
  const source = fs.readFileSync(filename, "utf8");
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: filename,
  }).outputText;
  const localRequire = (id) => {
    if (id === "@/lib/image") return { normalizeImageUrl: (value) => value };
    if (id === "react-native") return { Image: { getSize: (uri, success) => {
      measurements++;
      if (uri !== "slow.jpg") success(640, 480);
    } } };
    if (id.startsWith("@/")) return load(id.slice(2));
    return require(id);
  };
  new Function("require", "module", "exports", output)(localRequire, module, module.exports);
  return module.exports;
}
const inline = load("lib/inlineArticle");
const editor = load("lib/editorHtml");
const base = { id: "37c6bb58-ef74-4b6a-a228-f00d4651ebe8", title: "文章", authorName: "作者", authorAvatar: "", cover: "", views: 12 };
const titles = ["普通标题", "React <View> 用法", "</div><div>不是结构", "他说\"你好\"", "don't stop", "&quot; & < >", "class='ql-inline-article-list' data-articles='[]'"];
const escapeAttribute = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const getPosts = (html) => Array.from(html.matchAll(/<img\b[^>]*src="(picart-article:\/\/card\/[^\"]+)"/g), (match) => inline.decodeCardUri(match[1]));
(async () => {
  let count = 0;
  const image = '<img src="repeat.jpg">';
  const known = new Map([["repeat.jpg", { width: 400, height: 800 }]]);
  assert.match(await editor.prepareArticleHtml(image, 332, false, known), /width="300" height="600"/);
  assert.equal(measurements, 0);
  count++;
  await editor.prepareArticleHtml(image + image, 332);
  assert.equal(measurements, 1);
  count++;
  assert.match(await editor.prepareArticleHtml(image, 232), /width="200" height="150"/);
  assert.equal(measurements, 1);
  count++;
  const slow = await editor.prepareArticleHtml('<p>body</p><img src="slow.jpg">', 332);
  assert.ok(slow.includes("<p>body</p>") && slow.includes('width="300" height="169"'));
  count++;
  for (const title of titles) {
    const posts = [{ ...base, title }];
    for (const block of [inline.buildInlineArticleListHtml(posts), `<div data-articles="${escapeAttribute(JSON.stringify(posts))}" class = "extra ql-inline-article-list"><div>卡片内容</div></div>`]) {
      const input = `<p>前文</p>${block}<p>后文</p><p><img src="https://example.test/image.png" width="320" height="240" /></p>`;
      const prepared = await editor.prepareArticleHtml(input, 328, true);
      assert.deepEqual(getPosts(prepared), [posts]);
      assert.ok(prepared.includes('width="296" height="84"'));
      const restored = editor.toArticleHtml(prepared);
      assert.ok(restored.includes("前文") && restored.includes("后文"));
      assert.ok(restored.includes("https://example.test/image.png"));
      assert.deepEqual(getPosts(await editor.prepareArticleHtml(restored, 328)), [posts]);
      count++;
    }
  }
  const pair = [base, { ...base, id: "other-uuid", title: "第二篇" }];
  const grouped = await editor.prepareArticleHtml(inline.buildInlineArticleListHtml(pair) + "<p>组间正文</p>" + inline.buildInlineArticleListHtml([base]), 328);
  assert.deepEqual(getPosts(grouped), [pair, [base]]);
  assert.ok(grouped.includes('height="168"') && grouped.includes("组间正文"));
  count++;
  for (const invalid of ["<div class='ql-inline-article-list' data-articles='bad'><div>保留</div></div>", "<div class='not-ql-inline-article-list' data-articles='[]'>保留</div>", "<div class='ql-inline-article-list' data-articles='[]'>保留</div>"]) {
    assert.equal(inline.prepareInlineArticleAttachments(invalid, 328), invalid);
    count++;
  }
  console.log(`PASS: ${count} cases against current TypeScript source (special characters, attribute order, multi-card groups, roundtrip, ordinary images, malformed block preservation).`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
