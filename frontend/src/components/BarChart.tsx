import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { colors, radius } from "@/src/theme";

type Point = { date: string; count: number };

export function BarChart({
  data,
  height = 120,
  color = colors.brandPrimary,
  testID,
}: {
  data: Point[];
  height?: number;
  color?: string;
  testID?: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.count));
  return (
    <View style={[styles.wrap, { height: height + 22 }]} testID={testID}>
      <View style={[styles.bars, { height }]}>
        {data.map((d, i) => {
          const h = Math.max(2, (d.count / max) * height);
          return (
            <View key={i} style={styles.col}>
              {d.count > 0 && (
                <Text style={styles.value} numberOfLines={1}>
                  {d.count}
                </Text>
              )}
              <View
                style={[
                  styles.bar,
                  { height: h, backgroundColor: color, opacity: d.count === 0 ? 0.18 : 1 },
                ]}
              />
            </View>
          );
        })}
      </View>
      <View style={styles.labels}>
        {data.map((d, i) => {
          // show every nth label depending on length
          const skip = data.length > 14 ? 4 : data.length > 10 ? 2 : 1;
          if (i % skip !== 0 && i !== data.length - 1) {
            return <View key={i} style={styles.lbl} />;
          }
          const parts = d.date.split("-");
          return (
            <Text key={i} style={styles.lblTxt} numberOfLines={1}>
              {parts[2]}/{parts[1]}
            </Text>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: "100%" },
  bars: { flexDirection: "row", alignItems: "flex-end", gap: 4 },
  col: { flex: 1, alignItems: "center", justifyContent: "flex-end" },
  bar: { width: "100%", borderTopLeftRadius: radius.sm, borderTopRightRadius: radius.sm },
  value: { fontSize: 9, color: colors.muted, marginBottom: 2 },
  labels: { flexDirection: "row", gap: 4, marginTop: 4 },
  lbl: { flex: 1 },
  lblTxt: { flex: 1, fontSize: 9, color: colors.muted, textAlign: "center" },
});
