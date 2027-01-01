import type { DtoUserDto } from "@/api/generated";
import { useTheme } from "@/hooks/useTheme";
import { getImageUrl } from "@/lib/image";
import HugeIcon from "@/components/ui/HugeIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import { Avatar } from "../ui/Avatar";
import Button from "../ui/Button";
import ThemedText from "../ui/ThemedText";

type FollowedCardProps = {
  data: DtoUserDto;
  /** 是否展示关注按钮（自己出现在列表里时隐藏） */
  showFollowButton?: boolean;
  followLoading?: boolean;
  onToggleFollow?: (id: string, nextFollowed: boolean) => void;
  onPressUser?: (id: string) => void;
};

function FollowedCard({
  data,
  showFollowButton = true,
  followLoading = false,
  onToggleFollow,
  onPressUser,
}: FollowedCardProps) {
  const { theme } = useTheme();
  const { t } = useTranslation();
  const isFollowed = Boolean(data?.is_followed);

  return (
    <View style={styles.row}>
      <Pressable
        style={styles.userArea}
        onPress={() => data?.id != null && onPressUser?.(data.id)}
        hitSlop={4}
      >
        <Avatar uri={getImageUrl(data?.avatar, "large")} size={44} />
        <View style={styles.textArea}>
          <ThemedText variant="bodySmall" fontWeight="600" numberOfLines={1}>
            {data?.nickname || data?.username}
          </ThemedText>
          {data?.description ? (
            <ThemedText
              variant="caption"
              color={theme.secondary}
              numberOfLines={1}
            >
              {data.description}
            </ThemedText>
          ) : null}
        </View>
      </Pressable>

      {showFollowButton ? (
        <Button
          size="sm"
          shape="pill"
          tone="primary"
          variant={isFollowed ? "outline" : "primary"}
          loading={followLoading}
          label={
            isFollowed ? t("followsPage.followed") : t("article.follow")
          }
          icon={isFollowed ? Tick02Icon : UserAdd01Icon}
          onPress={() =>
            data?.id != null && onToggleFollow?.(data.id, !isFollowed)
          }
          style={styles.followBtn}
        />
      ) : null}
    </View>
  );
}

export default memo(FollowedCard);

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 12,
  },
  userArea: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  textArea: {
    flex: 1,
    gap: 2,
  },
  followBtn: {
    minWidth: 72,
  },
});
