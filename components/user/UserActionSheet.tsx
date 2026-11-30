import { api, CreateReportDtoTypeEnum, isAuthRedirectedError } from "@/api";
import ThemedText from "@/components/ui/ThemedText";
import { useConfirm } from "@/hooks/useConfirm";
import { useReport } from "@/hooks/useReport";
import { useSheetBackHandler } from "@/hooks/useSheetBackHandler";
import { useTheme } from "@/hooks/useTheme";
import { toast } from "@/hooks/useToast";
import {
  BottomSheetBackdrop,
  BottomSheetModal,
  BottomSheetView,
} from "@gorhom/bottom-sheet";
import BanIcon from "@hugeicons/core-free-icons/BanIcon";
import Flag01Icon from "@hugeicons/core-free-icons/Flag01Icon";
import HugeIcon from "@/components/ui/HugeIcon";
import { forwardRef, useCallback, useImperativeHandle, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";

export interface UserActionSheetRef {
  present: () => void;
  dismiss: () => void;
}

interface Props {
  title?: string;
  userId?: string | number;
  onClosed?: () => void;
}

function SheetHandle() {
  const { theme } = useTheme();
  return (
    <View style={[styles.sheetHandle, { backgroundColor: theme.border }]} />
  );
}

const UserActionSheet = forwardRef<UserActionSheetRef, Props>(
  function UserActionSheet({ title, userId, onClosed }, ref) {
    const { theme } = useTheme();
    const { t } = useTranslation();
    const { confirm } = useConfirm();
    const { report } = useReport();
    const sheetRef = useRef<BottomSheetModal>(null);
    const sheetBack = useSheetBackHandler(sheetRef);

    useImperativeHandle(ref, () => ({
      present: () => sheetRef.current?.present(),
      dismiss: () => sheetRef.current?.dismiss(),
    }));

    const renderBackdrop = useCallback(
      (props: React.ComponentProps<typeof BottomSheetBackdrop>) => (
        <BottomSheetBackdrop
          {...props}
          appearsOnIndex={0}
          disappearsOnIndex={-1}
          opacity={0.5}
          pressBehavior="close"
        />
      ),
      [],
    );

    const dismiss = useCallback(() => {
      sheetRef.current?.dismiss();
    }, []);

    const handleBlock = useCallback(() => {
      if (!userId) return;
      const idStr = String(userId);
      dismiss();
      confirm({
        title: t("article.blockUser"),
        message: t("article.blockConfirm"),
        confirmText: t("article.blockConfirmBtn"),
        onConfirm: async () => {
          try {
            await api.messageControllerBlockPrivateUser({
              userId: idStr,
              dtoBlockUserRequest: {},
            });
          } catch (error) {
            if (isAuthRedirectedError(error)) return;
            // 失败用 toast，不用系统 Alert
            toast.show(t("article.actionFailed"));
          }
        },
      });
    }, [userId, dismiss, confirm, t]);

    const handleReport = useCallback(() => {
      if (!userId) return;
      dismiss();
      // 失败提示由举报面板统一处理（面板内提示 + 保留选项可重试）
      report({
        onSubmit: async ({ category, reason }) => {
          await api.reportControllerCreate({
            dtoCreateReportRequest: {
              type: CreateReportDtoTypeEnum.User,
              category,
              reason,
              reported_user_id: String(userId),
            },
          });
        },
      });
    }, [userId, dismiss, report]);

    const items = [
      {
        key: "block",
        label: t("article.blockUser"),
        icon: <HugeIcon icon={BanIcon} size={20} />,
        onPress: handleBlock,
      },
      {
        key: "report",
        label: t("article.report"),
        icon: <HugeIcon icon={Flag01Icon} size={20} />,
        onPress: handleReport,
      },
    ];

    return (
      <BottomSheetModal
        ref={sheetRef}
        onAnimate={sheetBack.onAnimate}
        enableDynamicSizing
        enablePanDownToClose
        handleComponent={SheetHandle}
        backdropComponent={renderBackdrop}
        onDismiss={onClosed}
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
          {!!title && (
            <View style={styles.titleContainer}>
              <ThemedText size={15} fontWeight="600">
                {title}
              </ThemedText>
            </View>
          )}
          <View style={styles.content}>
            {items.map((item) => (
              <View key={item.key} style={styles.item}>
                <Pressable
                  style={styles.button}
                  accessibilityLabel={item.label}
                  accessibilityRole="button"
                  onPress={item.onPress}
                >
                  <View
                    style={[
                      styles.iconContainer,
                      { backgroundColor: theme.secondaryBackground },
                    ]}
                  >
                    {item.icon}
                  </View>
                  <ThemedText variant="bodySmall">{item.label}</ThemedText>
                </Pressable>
              </View>
            ))}
          </View>
        </BottomSheetView>
      </BottomSheetModal>
    );
  },
);

export default UserActionSheet;

const styles = StyleSheet.create({
  sheetBackground: {
    shadowColor: "#000",
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 16,
  },
  sheetContent: {
    overflow: "hidden",
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    alignSelf: "center",
    marginTop: 10,
  },
  titleContainer: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 14,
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
