const fs = require("fs");
const path = require("path");
const { withAppBuildGradle, WarningAggregator } = require("expo/config-plugins");

/**
 * 给 release / debug 包挂上项目自带的正式签名证书。
 *
 * 证书和密码在 <项目根>/keystore/signing.properties（该目录已 gitignore），
 * 而 android/ 每次 prebuild 都会重新生成、手改的 signingConfigs 会丢，所以由这个插件注入。
 *
 * debug 也挂同一张证书：微信 / QQ 开放平台按签名指纹校验，调试包用 debug.keystore
 * 时第三方 SDK 直接返回失败，且两个包签名不同没法互相覆盖安装。
 *
 * 注入的是一段**追加在 app/build.gradle 末尾**的 `android { }`：Gradle 允许重复打开
 * 同一个 extension，后写的配置覆盖前面模板里的 `signingConfig signingConfigs.debug`，
 * 这样不用去正则匹配模板里的 signingConfigs 段落，模板升级也不会失配。
 * 证书路径在 build 时才算（不是 prebuild 时写死），换密码只改 properties 即可。
 */

const MARKER = "// @release-signing-start";
const END_MARKER = "// @release-signing-end";

function buildBlock() {
  return `
${MARKER}
// 正式证书在 <项目根>/keystore 下，signing.properties 描述文件名 / 密码 / alias。
// 文件缺失时保持模板的 debug 签名，避免没有证书的机器直接 configure 失败。
def releaseSigningPropsFile = new File(rootDir.getParentFile(), "keystore/signing.properties")
if (releaseSigningPropsFile.exists()) {
    def releaseSigningProps = new Properties()
    releaseSigningPropsFile.withInputStream { releaseSigningProps.load(it) }
    def releaseKeystoreDir = new File(rootDir.getParentFile(), "keystore")
    android {
        signingConfigs {
            release {
                storeFile new File(releaseKeystoreDir, releaseSigningProps["storeFile"])
                storePassword releaseSigningProps["storePassword"]
                keyAlias releaseSigningProps["keyAlias"]
                keyPassword releaseSigningProps["keyPassword"]
            }
        }
        buildTypes {
            // debug 也用同一张证书：微信 / QQ 登录和分享按签名指纹校验，两边不一致时调试包永远调不起 SDK
            debug {
                signingConfig signingConfigs.release
            }
            release {
                signingConfig signingConfigs.release
            }
        }
    }
} else {
    logger.warn("[release-signing] 未找到 keystore/signing.properties，release 包仍用 debug 签名")
}
${END_MARKER}
`;
}

function applyReleaseSigning(contents) {
  const start = contents.indexOf(MARKER);
  const end = start === -1 ? -1 : contents.indexOf(END_MARKER, start);

  if (start !== -1 && end !== -1) {
    const tail = contents.slice(end + END_MARKER.length).replace(/^\n/, "");
    return contents.slice(0, start) + buildBlock().trimStart() + tail;
  }

  return `${contents.trimEnd()}\n${buildBlock()}`;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (cfg.modResults.language !== "groovy") {
      throw new Error(
        "withReleaseSigning: android/app/build.gradle 不是 Groovy，无法注入签名配置",
      );
    }
    const signingProps = path.join(
      cfg.modRequest.projectRoot,
      "keystore",
      "signing.properties",
    );
    if (!fs.existsSync(signingProps)) {
      WarningAggregator.addWarningAndroid(
        "withReleaseSigning",
        `未找到 ${signingProps}，release 包会沿用 debug 签名`,
      );
    }
    cfg.modResults.contents = applyReleaseSigning(cfg.modResults.contents);
    return cfg;
  });
};

module.exports.applyReleaseSigning = applyReleaseSigning;
module.exports.MARKER = MARKER;
