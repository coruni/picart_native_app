import { api } from "@/api";

const fetchArticle = (id: string) => api.articleControllerFindOne({ id });

let pending: { id: string; request: ReturnType<typeof fetchArticle> } | undefined;

// 导航和请求并行。只交给本次编辑页，避免下次编辑复用旧正文。
export function preloadEditArticle(id: string) {
  const entry = { id, request: fetchArticle(id) };
  pending = entry;
  // 导航取消时也要处理拒绝，正常进入时由发布页统一处理错误。
  void entry.request.catch(() => {});
  setTimeout(() => {
    if (pending === entry) pending = undefined;
  }, 5000);
}

export function loadEditArticle(id: string) {
  if (pending?.id !== id) return fetchArticle(id);
  const { request } = pending;
  pending = undefined;
  return request;
}
