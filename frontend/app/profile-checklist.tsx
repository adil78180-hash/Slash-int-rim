import { ScrollView, StyleSheet, Text, View, Pressable } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";

type Item = { key: string; label: string; done: boolean; hint?: string };

export default function ProfileChecklist() {
  const { user } = useAuth();
  if (!user) return null;

  const items: Item[] = [
    { key: "name", label: "Nom complet", done: !!user.full_name, hint: "Aide les entreprises à vous identifier" },
    { key: "phone", label: "Téléphone", done: !!user.phone, hint: "Pour être contacté avant une mission" },
    { key: "city", label: "Ville", done: !!user.city, hint: "Pour matcher les missions près de chez vous" },
    { key: "bio", label: "À propos", done: !!user.bio, hint: "Présentez-vous brièvement" },
    { key: "skills", label: "Compétences", done: (user.skills?.length || 0) > 0, hint: "Service en salle, CACES, etc." },
  ];

  const done = items.filter(i => i.done).length;
  const total = items.length;
  const pct = Math.round((done / total) * 100);

  return (
    <SafeAreaView style={styles.safe} edges={["top","bottom"]}>
      <View style={styles.headerBar}>
        <Pressable testID="back-button" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Complète ton profil</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.progressCard}>
          <Text style={styles.progressLabel}>Avancement</Text>
          <Text style={styles.progressValue}>{pct}%</Text>
          <Text style={styles.progressMeta}>{done} / {total} éléments complétés</Text>
          <View style={styles.bar}>
            <View style={[styles.barFill, { width: `${pct}%` }]} />
          </View>
        </View>

        <Text style={styles.section}>À réaliser</Text>
        {items.filter(i => !i.done).map(i => (
          <View key={i.key} style={styles.row} testID={`todo-${i.key}`}>
            <View style={styles.dotTodo}>
              <Ionicons name="ellipse-outline" size={18} color={colors.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowLabel}>{i.label}</Text>
              {i.hint && <Text style={styles.rowHint}>{i.hint}</Text>}
            </View>
            <Pressable
              testID={`fill-${i.key}`}
              onPress={() => router.push("/(tabs)/profile?edit=1")}
              style={styles.fillBtn}
            >
              <Text style={styles.fillTxt}>Compléter</Text>
            </Pressable>
          </View>
        ))}

        <Text style={styles.section}>Terminé</Text>
        {items.filter(i => i.done).map(i => (
          <View key={i.key} style={styles.row} testID={`done-${i.key}`}>
            <View style={styles.dotDone}>
              <Ionicons name="checkmark-circle" size={20} color={colors.success} />
            </View>
            <Text style={[styles.rowLabel, { flex: 1 }]}>{i.label}</Text>
          </View>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  headerBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: spacing.sm, paddingVertical: spacing.sm,
    borderBottomWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceSecondary,
  },
  iconBtn: { padding: spacing.xs },
  headerTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  scroll: { padding: spacing.lg, gap: spacing.sm },
  progressCard: {
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg, padding: spacing.lg, gap: 4, marginBottom: spacing.md,
  },
  progressLabel: { color: colors.onBrandPrimary, opacity: 0.8, fontSize: 13, fontWeight: "700" },
  progressValue: { color: colors.onBrandPrimary, fontSize: 36, fontWeight: "800" },
  progressMeta: { color: colors.onBrandPrimary, opacity: 0.85, fontSize: 12 },
  bar: { marginTop: spacing.sm, height: 6, backgroundColor: "rgba(0,0,0,0.15)", borderRadius: 3, overflow: "hidden" },
  barFill: { height: "100%", backgroundColor: colors.onBrandPrimary, borderRadius: 3 },
  section: { fontSize: 13, fontWeight: "700", color: colors.onSurfaceTertiary, textTransform: "uppercase", letterSpacing: 0.5, marginTop: spacing.md, marginBottom: spacing.xs },
  row: {
    flexDirection: "row", alignItems: "center", gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary, padding: spacing.md, borderRadius: radius.md,
    borderWidth: 1, borderColor: colors.border, marginBottom: spacing.xs,
  },
  dotTodo: { width: 28, alignItems: "center" },
  dotDone: { width: 28, alignItems: "center" },
  rowLabel: { color: colors.onSurface, fontWeight: "700", fontSize: 14 },
  rowHint: { color: colors.muted, fontSize: 12, marginTop: 2 },
  fillBtn: { backgroundColor: colors.brandSecondary, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.pill },
  fillTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 12 },
});
