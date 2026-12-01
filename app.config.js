const base = require("./app.json");

// 微信 / QQ 的 appid 都从这里读，和 lib/oauth.ts 用的是同一份环境变量
const WECHAT_APP_ID = process.env.EXPO_PUBLIC_WECHAT_APP_ID ?? "";
const QQ_APP_ID = process.env.EXPO_PUBLIC_QQ_APP_ID ?? "";
const UNIVERSAL_LINK = process.env.EXPO_PUBLIC_OAUTH_UNIVERSAL_LINK ?? "";

// 微信 SDK 混淆后类名会被改写，release 包必须保留这些包
const WECHAT_PROGUARD_RULES = [
  "-keep class com.tencent.mm.opensdk.** { *; }",
  "-keep class com.tencent.wxop.** { *; }",
  "-keep class com.tencent.mm.sdk.** { *; }",
].join("\n");

// 通用链接要按域名注册到苹果和微信后台，这里只从完整链接里取 host
const universalLinkDomain = (() => {
  try {
    return UNIVERSAL_LINK ? new URL(UNIVERSAL_LINK).host : "";
  } catch {
    return "";
  }
})();

const sdkPlugins = [
  [
    "expo-build-properties",
    { android: { extraProguardRules: WECHAT_PROGUARD_RULES } },
  ],
  // 不接微信支付，关掉可以少一堆 iOS 审核麻烦
  ["expo-wechat", { enablePay: false }],
  // expo-qq 插件的 options 是必填的，没 appid 时干脆不挂，否则 prebuild 直接崩
  ...(QQ_APP_ID ? [["expo-qq", { appId: QQ_APP_ID }]] : []),
];

module.exports = {
  expo: {
    ...base.expo,
    // schema 里 QQ 要求 tencent<appid>，微信就是 appid 本身
    scheme: [
      base.expo.scheme,
      WECHAT_APP_ID,
      QQ_APP_ID ? `tencent${QQ_APP_ID}` : "",
    ].filter(Boolean),
    ios: {
      ...base.expo.ios,
      associatedDomains: universalLinkDomain
        ? [`applinks:${universalLinkDomain}`]
        : [],
    },
    plugins: [...base.expo.plugins, ...sdkPlugins],
  },
};
