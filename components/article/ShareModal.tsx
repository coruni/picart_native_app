import {
  api,
  CreateReportDtoTypeEnum,
  isAuthRedirectedError,
} from "@/api";
import { shareArticle } from "@/api/compat";
import { ArticleData } from "@/types/article";
import CollectionActionSheet, { CollectionActionMode } from "@/components/collection/CollectionActionSheet";
import { ensureLoggedInForAction } from "@/lib/authGate";
import { useAuthStore } from "@/store/authStore";
import ThemedText from "@/components/ui/ThemedText";
import { useConfirm } from "@/hooks/useConfirm";
import { useReport } from "@/hooks/useReport";
import { useTheme } from "@/hooks/useTheme";
import { useToast } from "@/hooks/useToast";
import { getApiErrorMessage } from "@/lib/apiMessage";
import Clipboard from "@react-native-clipboard/clipboard";

import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import { useFocusEffect } from "expo-router";
import BanIcon from "@hugeicons/core-free-icons/BanIcon";
import BookmarkAdd01Icon from "@hugeicons/core-free-icons/BookmarkAdd01Icon";
import BookmarkRemove01Icon from "@hugeicons/core-free-icons/BookmarkRemove01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Flag01Icon from "@hugeicons/core-free-icons/Flag01Icon";
import HeartCrackIcon from "@hugeicons/core-free-icons/HeartCrackIcon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import UserRemove01Icon from "@hugeicons/core-free-icons/UserRemove01Icon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import HugeIcon from "@/components/ui/HugeIcon";
import React, { forwardRef, useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BackHandler,
  Pressable,
  Share,
  StyleSheet,
  View,
} from "react-native";

export type ShareMenuItem = {
  label: string;
  key: string;
  icon: React.ReactNode;
  onPress: () => void;
};

type Props = {
  data?: ArticleData;
  title?: string;
  actions?: ShareMenuItem[];
  enabledKeys?: string[];
  onFollowChange?: (isFollowed: boolean) => void;
  // 操作失败时的提示出口。默认走全局 toast
  onError?: (message: string) => void;
  onClose: () => void;
  // 合集详情页传入：菜单只显示「移出合集」，并从该合集移除
  collectionId?: string;
  onCollectionChanged?: () => void;
  // 由调用方接管合集选择面板（避免面板嵌在分享面板里被一起卸载）
  onOpenCollection?: (mode: CollectionActionMode) => void;
};

const WEB_URL = process.env.EXPO_PUBLIC_WEB_URL;

function SheetHandle() {
  const { theme } = useTheme();
  return (
    <View style={styles.sheetHandleContainer} collapsable={false}>
      <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
    </View>
  );
}

function ShareActionItem({ item }: { item: ShareMenuItem }) {
  const { theme } = useTheme();
  return (
    <View style={styles.item}>
      <Pressable
        style={styles.button}
        accessibilityLabel={item.label}
        accessibilityRole="button"
        onPress={item.onPress}
      >
        <View style={[styles.iconContainer, { backgroundColor: theme.muted }]}>{item.icon}</View>
        <ThemedText variant="bodySmall">{item.label}</ThemedText>
      </Pressable>
    </View>
  );
}

const ShareModal = forwardRef<BottomSheetModal, Props>(function ShareModal(
  { title, data, actions, enabledKeys, onFollowChange, onError, onClose, collectionId, onCollectionChanged, onOpenCollection },
  ref,
) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const { confirm } = useConfirm();
  const { report } = useReport();
  const { showToast } = useToast();
  const viewerId = useAuthStore((s) => s.profile?.id ?? s.user?.id);
  const [collectionMode, setCollectionMode] = useState<CollectionActionMode | null>(null);

  /** 统一失败提示：原生 Modal 里由宿主接管，其它场景用 toast（不用系统 Alert） */
  const notifyError = useCallback(
    (message: string) => {
      if (onError) {
        onError(message);
        return;
      }
      showToast(message);
    },
    [onError, showToast],
  );
  const resolvedTitle = title ?? t("article.moreActions");
  const [isOpen, setIsOpen] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [localFollowed, setLocalFollowed] = useState(
    data?.author?.is_followed ?? false,
  );

  useEffect(() => {
    setLocalFollowed(data?.author?.is_followed ?? false);
  }, [data?.author?.id, data?.author?.is_followed]);

  useFocusEffect(
    useCallback(() => {
      if (!isOpen) return;
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();
        return true;
      });
      return () => sub.remove();
    }, [isOpen, ref]),
  );

  const dismiss = useCallback(() => {
    (ref as React.RefObject<BottomSheetModal>)?.current?.dismiss();
  }, [ref]);

  const renderBackdrop = useCallback(
    (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
      <BottomSheetBackdrop
        {...props}
        appearsOnIndex={0}
        disappearsOnIndex={-1}
        opacity={0.5}
        pressBehavior="none"
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} />
      </BottomSheetBackdrop>
    ),
    [dismiss],
  );

  const handleDislike = useCallback(async () => {
    if (!data) return;
    dismiss();
    confirm({
      title: t("article.dislike"),
      message: t("article.dislikeConfirm"),
      confirmText: t("confirm"),
      onConfirm: async () => {
        try {
          await api.articleControllerDislikeArticle({ id: String(data.id) });
        } catch (error) {
          if (isAuthRedirectedError(error)) return;
            }
      },
    });
  }, [confirm, data, dismiss, notifyError, t]);

  const handleReport = useCallback(() => {
    if (!data?.id) return;
    dismiss();
    // 失败提示由举报面板统一处理（面板内提示 + 保留选项可重试），这里不要吞错也不要弹系统弹窗
    report({
      onSubmit: async ({ category, reason }) => {
        await api.reportControllerCreate({
          dtoCreateReportRequest: {
            type: CreateReportDtoTypeEnum.Article,
            category,
            reason,
            reported_article_id: String(data.id),
          },
        });
      },
    });
  }, [data, dismiss, report]);

  const handleBlock = useCallback(() => {
    if (!data?.author?.id) return;
    dismiss();
    confirm({
      title: t("article.blockUser"),
      message: t("article.blockConfirm"),
      confirmText: t("article.blockConfirmBtn"),
      onConfirm: async () => {
        try {
          await api.messageControllerBlockPrivateUser({
            userId: String(data.author!.id),
            dtoBlockUserRequest: {},
          });
        } catch (error) {
          if (isAuthRedirectedError(error)) return;
            }
      },
    });
  }, [data, dismiss, confirm, notifyError, t]);

  const handleCopyLink = useCallback(async () => {
    if (!data) return;
    const url = `${WEB_URL}/article/${data.id}`;
    Clipboard.setString(url);
    dismiss();
    // 复制链接本身已完成，计数失败不影响剪贴板。
    void shareArticle(String(data.id), "link").catch(() => {});
  }, [data, dismiss]);

  const handleFollow = useCallback(async () => {
    if (!data?.author?.id || followLoading) return;

    const nextFollowed = !localFollowed;
    dismiss();
    setFollowLoading(true);

    try {
      if (nextFollowed) {
        await api.userControllerFollow({ id: String(data.author.id) });
      } else {
        await api.userControllerUnfollow({ id: String(data.author.id) });
      }

      setLocalFollowed(nextFollowed);
      onFollowChange?.(nextFollowed);
    } catch (error) {
      if (isAuthRedirectedError(error)) return;
    } finally {
      setFollowLoading(false);
    }
  }, [data, dismiss, followLoading, localFollowed, notifyError, onFollowChange, t]);

  const handleShare = useCallback(async () => {
    if (!data) return;
    const url = `${WEB_URL}/article/${data.id}`;
    dismiss();
    try {
      const result = await Share.share({ message: url, url });
      // 用户取消的不算一次分享
      if (result.action === Share.sharedAction) {
        // 系统面板无法可靠识别目标平台，不把它冒记为复制链接。
        void shareArticle(String(data.id), "other").catch(() => {});
      }
    } catch {
      // user cancelled
    }
  }, [data, dismiss]);

  const isOwnArticle = useMemo(() => {
    const authorId = data?.author_id ?? data?.author?.id;
    return !!viewerId && !!authorId && String(authorId) === String(viewerId);
  }, [data?.author_id, data?.author?.id, viewerId]);
  const articleId = data?.id ? String(data.id) : undefined;

  const openCollectionSheet = useCallback((mode: CollectionActionMode) => {
    if (!articleId || !ensureLoggedInForAction()) return;
    // 调用方接管时不要在分享面板内部叠 Modal，否则分享面板卸载会带走合集面板
    if (onOpenCollection) {
      onOpenCollection(mode);
      return;
    }
    setCollectionMode(mode);
  }, [articleId, onOpenCollection]);

  const handleRemoveFromCollection = useCallback(async () => {
    if (!collectionId || !articleId || !ensureLoggedInForAction()) return;
    dismiss();
    try {
      await api.collectionControllerRemoveArticle({
        id: collectionId,
        articleId,
      });
      onCollectionChanged?.();
    } catch (error) {
      if (isAuthRedirectedError(error)) return;
      notifyError(getApiErrorMessage(error, t("collectionPage.removeArticleFailed")));
    }
  }, [articleId, collectionId, dismiss, notifyError, onCollectionChanged, t]);

  // 图标跟随主题前景色：dark 下 currentColor 不会变成浅色，黑夜模式会看不见
  const icons = useMemo(
    () => ({
      dislike: <HugeIcon icon={HeartCrackIcon} size={20} color={theme.foreground} />,
      report: <HugeIcon icon={Flag01Icon} size={20} color={theme.foreground} />,
      block: <HugeIcon icon={BanIcon} size={20} color={theme.foreground} />,
      copy: <HugeIcon icon={Link01Icon} size={20} color={theme.foreground} />,
      followAdd: <HugeIcon icon={UserAdd01Icon} size={20} color={theme.foreground} />,
      followRemove: <HugeIcon icon={UserRemove01Icon} size={20} color={theme.foreground} />,
      share: <HugeIcon icon={MoreHorizontalIcon} size={20} color={theme.foreground} />,
      addToCollection: <HugeIcon icon={BookmarkAdd01Icon} size={20} color={theme.foreground} />,
      removeFromCollection: <HugeIcon icon={BookmarkRemove01Icon} size={20} color={theme.foreground} />,
    }),
    [theme.foreground],
  );

  const menuItems = useMemo((): ShareMenuItem[] => {
    // 合集列表里的卡片菜单只给「移出合集」
    if (collectionId) {
      return [{
        label: t("collectionPage.removeFromCollection"),
        key: "removeFromCollection",
        onPress: () => void handleRemoveFromCollection(),
        icon: icons.removeFromCollection,
      }];
    }
    const isFollowed = localFollowed;
    const baseItems: ShareMenuItem[] = [
      {
        label: t("article.dislike"),
        key: "dislike",
        onPress: handleDislike,
        icon: icons.dislike,
      },
      {
        label: t("article.report"),
        key: "report",
        onPress: handleReport,
        icon: icons.report,
      },
      {
        label: t("article.blockUser"),
        key: "block",
        onPress: handleBlock,
        icon: icons.block,
      },
      {
        label: t("article.copyLink"),
        key: "copy",
        onPress: handleCopyLink,
        icon: icons.copy,
      },
      {
        label: isFollowed ? t("article.unfollow") : t("article.follow"),
        key: "follow",
        onPress: handleFollow,
        icon: isFollowed ? icons.followRemove : icons.followAdd,
      },
      {
        label: t("article.shareViaSystem"),
        key: "share",
        onPress: handleShare,
        icon: icons.share,
      },
    ];
    // 普通卡片只提供加入合集；移出合集只在合集详情的卡片菜单里出现
    const collectionActions: ShareMenuItem[] = isOwnArticle ? [
      {
        label: t("collectionPage.addToCollection"),
        key: "addToCollection",
        onPress: () => openCollectionSheet("add"),
        icon: icons.addToCollection,
      },
    ] : [];
    const allActions = [...baseItems, ...collectionActions];
    if (!enabledKeys) return allActions;
    return allActions.filter((item) => enabledKeys.includes(item.key));
  }, [
    t,
    enabledKeys,
    localFollowed,
    icons,
    handleDislike,
    handleReport,
    handleBlock,
    handleCopyLink,
    handleFollow,
    handleShare,
    collectionId,
    isOwnArticle,
    openCollectionSheet,
    handleRemoveFromCollection,
  ]);

  const items = actions ?? menuItems;

  return (
    <>
      <BottomSheetModal
        ref={ref}
        enableDynamicSizing
        enablePanDownToClose
        handleComponent={SheetHandle}
        backdropComponent={renderBackdrop}
        onAnimate={(_, toIndex) => {
          setIsOpen(toIndex >= 0);
        }}
        onDismiss={() => {
          setIsOpen(false);
          onClose();
        }}
        backgroundStyle={[
          styles.sheetBackground,
          {
            backgroundColor: theme.card,
            borderTopLeftRadius: 16,
            borderTopRightRadius: 16,
          },
        ]}
      >
        <BottomSheetView style={styles.sheetContent}>
          {!!resolvedTitle && (
            <View style={styles.titleContainer}>
              <ThemedText size={15} fontWeight="600">
                {resolvedTitle}
              </ThemedText>
            </View>
          )}
          <View style={styles.content}>
            {items.map((item) => <ShareActionItem key={item.key} item={item} />)}
          </View>
        </BottomSheetView>
      </BottomSheetModal>
      {collectionMode && (
        <CollectionActionSheet
          visible
          articleId={data?.id ? String(data.id) : undefined}
          mode={collectionMode}
          // 合集面板关掉后由 Modal 栈自动恢复分享面板，不要在这里 dismiss 它
          onClose={() => setCollectionMode(null)}
          onDone={() => onCollectionChanged?.()}
        />
      )}
    </>
  );
});

export default ShareModal;

const styles = StyleSheet.create({
  sheetBackground: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 16,
  },
  sheetHandleContainer: {
    width: "100%",
    alignItems: "center",
    paddingTop: 10,
    paddingBottom: 8,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
  },
  sheetContent: {
    overflow: "hidden",
  },
  titleContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 6,
    paddingBottom: 14,
  },
  content: {
    paddingBottom: 12,
  },
  item: {
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconContainer: {
    justifyContent: "center",
    alignItems: "center",
    width: 26,
    height: 26,
    borderRadius: 13,
  },
});
