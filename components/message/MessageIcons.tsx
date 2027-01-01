import { useTheme } from "@/hooks/useTheme";
import Svg, { Circle, Defs, G, LinearGradient, Path, Stop } from "react-native-svg";

const SIZE = 32;
const SYSTEM_ACCENT = "#DB8734";

function Sparkle({ color }: { color: string }) {
  return (
    <Path
      d="M5 0Q5.7 4.3 10 5Q5.7 5.7 5 10Q4.3 5.7 0 5Q4.3 4.3 5 0Z"
      fill={color}
    />
  );
}

export function NotificationsIcon({ active }: { active?: boolean }) {
  const { theme } = useTheme();
  const ink = active ? "#657BDD" : theme.mutedForeground;

  return (
    <Svg width={SIZE} height={SIZE} viewBox="0 0 48 48">
      <Defs>
        <LinearGradient id="bell" x1="25%" y1="0%" x2="70%" y2="100%">
          <Stop offset="0" stopColor={active ? "#F5F6FF" : theme.card} />
          <Stop offset="1" stopColor={active ? "#A5BAFF" : theme.muted} />
        </LinearGradient>
      </Defs>
      <G stroke={ink} strokeWidth={2.6} strokeLinejoin="round">
        <Circle cx={23} cy={36} r={5.6} fill={active ? "#FFE19A" : theme.card} />
        <Path
          d="M11 17 12 6Q12.4 3.5 14.7 5L22 11H24L31.3 5Q33.6 3.5 34 6L35 17Z"
          fill={active ? "#C8D5FF" : theme.card}
        />
        <Path
          d="M23 10C15 10 10 15 10 23Q10 27 6.8 31Q4 35.8 10 36H36Q42 35.8 39.2 31Q36 27 36 23C36 15 31 10 23 10Z"
          fill="url(#bell)"
        />
      </G>
      <Path d="M15 21Q16 16 21 15" fill="none" stroke="white" strokeWidth={3} strokeLinecap="round" />
      <Path d="M12 31H34" stroke={ink} strokeOpacity={0.55} strokeWidth={2.4} strokeLinecap="round" />
      <G transform="translate(37 9)"><Sparkle color={ink} /></G>
      <G transform="translate(1 18) scale(.68)"><Sparkle color={ink} /></G>
    </Svg>
  );
}

export function SystemIcon({ active }: { active?: boolean }) {
  const { theme } = useTheme();
  const ink = active ? SYSTEM_ACCENT : theme.mutedForeground;

  return (
    <Svg width={SIZE} height={SIZE} viewBox="0 0 48 48">
      <Defs>
        <LinearGradient id="horn" x1="25%" y1="0%" x2="70%" y2="100%">
          <Stop offset="0" stopColor={active ? "#FFF9EA" : theme.card} />
          <Stop offset="1" stopColor={active ? "#FFD08C" : theme.muted} />
        </LinearGradient>
      </Defs>
      <G transform="rotate(-12 24 24)" stroke={ink} strokeWidth={2.6} strokeLinejoin="round">
        <Path d="M10 27H17L19 37Q19.5 40 16 40H14Q11.5 40 11 37Z" fill={active ? "#FFBB78" : theme.muted} />
        <Path
          d="M13 15H16Q23 15 31 9V35Q23 29 16 29H13Z"
          fill="url(#horn)"
        />
        <Path
          d="M15 15H11A7 7 0 0 0 11 29H15ZM30 10A3 3 0 0 1 36 10V34A3 3 0 0 1 30 34Z"
          fill={active ? "#FFBE77" : theme.card}
        />
        <Path d="M19 19 25 17" stroke="white" strokeLinecap="round" />
      </G>
      <G transform="translate(37 12)"><Sparkle color={ink} /></G>
      <G transform="translate(5 6) scale(.75)"><Sparkle color={ink} /></G>
    </Svg>
  );
}
