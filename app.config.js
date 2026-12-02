const base = require("./app.json");

// QQ 插件的 appid 从这里读，和 lib/oauth.ts 用的是同一份环境变量；
// 微信 appid 只在运行时交给 SDK，不用进 config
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

// ATS 默认只放行 https，http 图片 / 视频正式包会直接白图。
// 只留 NSAllowsArbitraryLoads 一个键：再声明 InWebContent / ForMedia 会让它在 iOS 10+ 被忽略。
const IOS_ATS = {
  NSAppTransportSecurity: {
    NSAllowsArbitraryLoads: true,
  },
};

const sdkPlugins = [
  [
    "expo-build-properties",
    {
      android: {
        extraProguardRules: WECHAT_PROGUARD_RULES,
        // debug 清单自己放行了明文，正式包没有这层兜底，http 资源全靠这个开关
        usesCleartextTraffic: true,
      },
    },
  ],
  // 不接微信支付，关掉可以少一堆 iOS 审核麻烦
  ["expo-wechat", { enablePay: false }],
  // expo-qq 插件的 options 是必填的，没 appid 时干脆不挂，否则 prebuild 直接崩
  ...(QQ_APP_ID ? [["expo-qq", { appId: QQ_APP_ID }]] : []),
];

module.exports = {
  expo: {
    ...base.expo,
    // 微信 / QQ 的 App 端登录走 SDK 回调（code / access_token），不经过 URL scheme，
    // scheme 只留 app.json 里那一个，多了会让 expo-linking 每次解析都 warn 找不到首选
    scheme: base.expo.scheme,
    ios: {
      ...base.expo.ios,
      associatedDomains: universalLinkDomain
        ? [`applinks:${universalLinkDomain}`]
        : [],
      infoPlist: { ...base.expo.ios.infoPlist, ...IOS_ATS },
    },
    plugins: [...base.expo.plugins, ...sdkPlugins],
  },
};
