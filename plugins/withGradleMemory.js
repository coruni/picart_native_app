const { withGradleProperties } = require("expo/config-plugins");

// packageRelease 要一次性把所有资源 / native 库压进 APK，模板默认 2G 堆在 CI 上会偶发
// OOM（表现为 PackageAndroidArtifact$IncrementalSplitterRunnable 失败），这里统一提到 4G。
const JVM_ARGS_KEY = "org.gradle.jvmargs";
const JVM_ARGS_VALUE = "-Xmx4096m -XX:MaxMetaspaceSize=1024m -Dfile.encoding=UTF-8";

module.exports = function withGradleMemory(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const item = props.find((prop) => prop.type === "property" && prop.key === JVM_ARGS_KEY);
    if (item) {
      item.value = JVM_ARGS_VALUE;
    } else {
      props.push({ type: "property", key: JVM_ARGS_KEY, value: JVM_ARGS_VALUE });
    }
    return cfg;
  });
};
