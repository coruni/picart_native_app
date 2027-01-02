import type {
  WithSpringConfig,
  WithTimingConfig,
} from "react-native-reanimated";
import { Easing } from "react-native-reanimated";

/**
 * 私信新消息入场（尾角弹出）：以靠尾巴的一角为原点弹出来，末尾回弹一下再落定。
 * 示意见 docs/design/chat-message-motion.html 方案 B，规范见 DESIGN_CONSTRAINTS §3.7。
 */
export const CHAT_ENTER: {
  scaleFrom: number;
  spring: WithSpringConfig;
  opacity: WithTimingConfig;
  reducedOpacity: WithTimingConfig;
  freshWindowMs: number;
} = {
  scaleFrom: 0.5,
  // 起始 scale .5 → 1，这组参数会先过冲到约 1.05 再收回
  spring: { stiffness: 320, damping: 18, mass: 0.7 },
  opacity: { duration: 140, easing: Easing.out(Easing.cubic) },
  // 系统开启「减弱动态效果」时只保留淡入
  reducedOpacity: { duration: 200, easing: Easing.out(Easing.cubic) },
  // 入场标记的存活时长：动画播完即失效，列表回收重挂时不会再弹一次
  freshWindowMs: 900,
};
