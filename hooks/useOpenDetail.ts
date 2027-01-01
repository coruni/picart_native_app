import { useNavigationContainerRef, useRouter } from "expo-router";
import { useCallback } from "react";

type DetailPath = "/article/[id]" | "/collection/[id]";

// 合集 → 文章 → 合集，或从目录选回之前的文章时，复用原页面和滚动位置。
// 仅在点击时读取根栈，避免列表中的每个卡片订阅全局路由变化。
export function useOpenDetail() {
  const navigation = useNavigationContainerRef();
  const router = useRouter();
  return useCallback((pathname: DetailPath, id: string, extra?: { author?: string; data?: string }) => {
    if (!id) return;
    const state = navigation.current?.getRootState();
    if (state?.type === "stack") {
      for (let i = state.index; i >= 0; i--) {
        const route = state.routes[i];
        const params = route.params as { id?: string } | undefined;
        if (route.name !== pathname.slice(1) || params?.id !== id) continue;
        if (i < state.index) router.dismiss(state.index - i);
        return;
      }
    }
    router.push({ pathname, params: { ...extra, id } }, { dangerouslySingular: true });
  }, [navigation, router]);
}
