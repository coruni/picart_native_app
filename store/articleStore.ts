import { api } from "@/api";
import type { DtoArticleDto } from "@/api/generated";
import { create } from "zustand";

export type ArticleItem = DtoArticleDto;

interface ArticleCacheState {
  cache: Record<string, ArticleItem[]>;
}

export const useArticleCacheStore = create<ArticleCacheState>()(() => ({
  cache: {},
}));

// 请求去重（不放入 store）
const inflight = new Map<string, Promise<void>>();

// 退出登录 / 换号时自增：换号前发出去的请求回来时不能再写进缓存，否则旧账号的数据又被写了回去
let cacheGeneration = 0;

export function getCachedArticles(key: string): ArticleItem[] | null {
  return useArticleCacheStore.getState().cache[key] ?? null;
}

export function setCachedArticles(key: string, data: ArticleItem[]): void {
  useArticleCacheStore.setState((s) => ({
    cache: { ...s.cache, [key]: data },
  }));
}

export function invalidateArticleCache(key: string): void {
  useArticleCacheStore.setState((s) => {
    const { [key]: _, ...rest } = s.cache;
    return { cache: rest };
  });
  inflight.delete(key);
}

/**
 * 退出登录 / 换号：整份丢掉。
 *
 * feed 里带 is_liked / is_favorited / is_followed，都是「当前登录用户视角」的字段，
 * 不清就会拿上一个账号的点赞、收藏状态渲染；在途请求靠 generation 作废。
 */
export function resetArticleCache(): void {
  cacheGeneration += 1;
  inflight.clear();
  useArticleCacheStore.setState({ cache: {} });
}

/** 预加载指定 key 的第一页数据（幂等，重复调用安全） */
async function prefetch(
  key: string,
  fetcher: () => Promise<ArticleItem[]>,
): Promise<void> {
  if (useArticleCacheStore.getState().cache[key]) return;
  const existing = inflight.get(key);
  if (existing) return existing;
  const generation = cacheGeneration;
  const p = fetcher()
    .then((data) => {
      // 期间登出/换号了，这份数据属于上一个人，丢掉
      if (generation !== cacheGeneration || inflight.get(key) !== p) return;
      setCachedArticles(key, data);
    })
    .catch((e) => {
      console.error("[articleStore] prefetch failed:", key, e);
    })
    .finally(() => {
      if (inflight.get(key) === p) inflight.delete(key);
    });
  inflight.set(key, p);
  return p;
}

const HOME_KEY = "home";
const PAGE_SIZE = 20;

/** app 启动时预加载首页 feed */
export function prefetchHomeFeed(): Promise<void> {
  return prefetch(HOME_KEY, async () => {
    const { data: res } = await api.articleControllerFindAll({ page: 1, limit: PAGE_SIZE });
    return res.data?.list ?? [];
  });
}

/** 预加载某个圈子分类的第一页文章 */
export function prefetchCircleFeed(categoryId: string): Promise<void> {
  return prefetch(`circle:${categoryId}`, async () => {
    const { data: res } = await api.articleControllerFindAll({
      page: 1,
      limit: PAGE_SIZE,
      categoryId: categoryId,
    });
    return res.data?.list ?? [];
  });
}
