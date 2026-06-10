import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Mission } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDate } from "@/src/utils/format";

type StatusFilter = "all" | "open" | "suspended" | "closed";

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: "all", label: "Toutes" },
  { value: "open", label: "Ouvertes" },
  { value: "suspended", label: "Suspendues" },
  { value: "closed", label: "Clôturées" },
];

export default function AdminMissions() {
  const [missions, setMissions] = useState<Mission[]>([]);
  const [status, setStatus] = useState<StatusFilter>("all");
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (status !== "all") qs.set("status", status);
      if (q.trim()) qs.set("q", q.trim());
      const data = await api<{ items: Mission[] }>(`/admin/missions?${qs.toString()}`);
      setMissions(data.items);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [status, q]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const statusColor = (s: string) => {
    if (s === "open") return colors.success;
    if (s === "suspended") return colors.warning;
    if (s === "closed") return colors.muted;
    return colors.muted;
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>Missions</Text>
        <Pressable
          testID="admin-create-mission-btn"
          onPress={() => router.push("/admin-create-mission")}
          style={styles.createBtn}
        >
          <Ionicons name="add" size={20} color={colors.onBrandPrimary} />
          <Text style={styles.createTxt}>Nouvelle</Text>
        </Pressable>
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.muted} />
        <TextInput
          testID="admin-missions-search"
          placeholder="Titre, lieu, secteur..."
          placeholderTextColor={colors.muted}
          value={q}
          onChangeText={setQ}
          onSubmitEditing={load}
          returnKeyType="search"
          style={styles.searchInput}
        />
      </View>

      <View style={styles.chipRow}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipContent}
        >
          {FILTERS.map((f) => {
            const sel = f.value === status;
            return (
              <Pressable
                key={f.value}
                testID={`mission-filter-${f.value}`}
                onPress={() => setStatus(f.value)}
                style={[styles.chip, sel && styles.chipSelected]}
              >
                <Text style={[styles.chipTxt, sel && styles.chipTxtSelected]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={missions}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="briefcase-outline" size={32} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucune mission.</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`admin-mission-${item.id}`}
              onPress={() => router.push(`/admin-mission/${item.id}`)}
              style={styles.card}
            >
              <View style={styles.cardTop}>
                <View style={styles.sectorChip}>
                  <Text style={styles.sectorChipTxt}>{item.sector}</Text>
                </View>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: statusColor(item.status) + "22" },
                  ]}
                >
                  <View style={[styles.dot, { backgroundColor: statusColor(item.status) }]} />
                  <Text style={[styles.statusTxt, { color: statusColor(item.status) }]}>
                    {item.status === "open" ? "Ouverte" : item.status === "suspended" ? "Suspendue" : "Clôturée"}
                  </Text>
                </View>
              </View>
              <Text style={styles.cardTitle} numberOfLines={2}>
                {item.title}
              </Text>
              {item.company_name ? (
                <Text style={styles.companyTxt}>{item.company_name}</Text>
              ) : null}
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={13} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.location}</Text>
                <Text style={[styles.metaTxt, { marginLeft: spacing.sm }]}>
                  · {formatDate(item.start_date)} → {formatDate(item.end_date)}
                </Text>
                <Text style={[styles.metaTxt, { marginLeft: spacing.sm, color: colors.brandPrimary, fontWeight: "700" }]}>
                  · {item.hourly_rate.toFixed(2)} €/h
                </Text>
              </View>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  title: { fontSize: 24, fontWeight: "700", color: colors.onSurface },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  createTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  searchInput: { flex: 1, paddingVertical: 10, color: colors.onSurface, fontSize: 14 },
  chipRow: { height: 56, justifyContent: "center" },
  chipContent: { paddingHorizontal: spacing.lg, gap: spacing.sm, alignItems: "center" },
  chip: {
    flexShrink: 0,
    height: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
  },
  chipSelected: { backgroundColor: colors.surfaceInverse, borderColor: colors.surfaceInverse },
  chipTxt: { fontSize: 13, color: colors.onSurfaceTertiary, fontWeight: "600" },
  chipTxtSelected: { color: colors.onSurfaceInverse },
  list: { padding: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectorChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusTxt: { fontSize: 11, fontWeight: "700" },
  cardTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 15, marginTop: 2 },
  companyTxt: { color: colors.onSurfaceTertiary, fontSize: 12 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4, flexWrap: "wrap" },
  metaTxt: { color: colors.muted, fontSize: 11 },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, fontSize: 13 },
});
