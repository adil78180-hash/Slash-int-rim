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
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, SECTORS, spacing } from "@/src/theme";
import { formatDate } from "@/src/utils/format";
import { formatRate } from "@/src/utils/format";

export default function MissionsTab() {
  const { user, commission } = useAuth();
  const isCompany = user?.role === "company";
  const [missions, setMissions] = useState<Mission[]>([]);
  const [sector, setSector] = useState<string>("Tous");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      if (isCompany) {
        const data = await api<Mission[]>("/missions/mine/list");
        setMissions(data);
      } else {
        const qs = new URLSearchParams();
        if (sector && sector !== "Tous") qs.set("sector", sector);
        if (search.trim()) qs.set("q", search.trim());
        const data = await api<Mission[]>(`/missions?${qs.toString()}`);
        setMissions(data);
      }
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [sector, search, isCompany]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>{isCompany ? "Mes annonces" : "Missions"}</Text>
        {isCompany && (
          <Pressable
            testID="create-mission-btn"
            onPress={() => router.push("/create-mission")}
            style={styles.createBtn}
          >
            <Ionicons name="add" size={20} color={colors.onBrandPrimary} />
            <Text style={styles.createBtnTxt}>Publier</Text>
          </Pressable>
        )}
      </View>

      {!isCompany && (
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.muted} />
          <TextInput
            testID="missions-search-input"
            placeholder="Rechercher une mission..."
            placeholderTextColor={colors.muted}
            value={search}
            onChangeText={setSearch}
            onSubmitEditing={load}
            returnKeyType="search"
            style={styles.searchInput}
          />
        </View>
      )}

      {!isCompany && (
        <View style={styles.chipRow}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipContent}
          >
            {SECTORS.map((s) => {
              const selected = s === sector;
              return (
                <Pressable
                  key={s}
                  testID={`sector-chip-${s}`}
                  onPress={() => setSector(s)}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipTxt, selected && styles.chipTxtSelected]}>{s}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      )}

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
              <Ionicons name="search-outline" size={36} color={colors.muted} />
              <Text style={styles.emptyTxt}>
                {isCompany
                  ? "Vous n'avez encore publié aucune mission."
                  : "Aucune mission ne correspond à votre recherche."}
              </Text>
            </View>
          }
          renderItem={({ item }) => (
            <Pressable
              testID={`mission-card-${item.id}`}
              onPress={() => router.push(`/mission/${item.id}`)}
              style={styles.card}
            >
              <View style={styles.cardTop}>
                <View style={styles.sectorChip}>
                  <Text style={styles.sectorChipTxt}>{item.sector}</Text>
                </View>
                <Text style={styles.rate}>{formatRate(item.hourly_rate, !isCompany, commission)}</Text>
              </View>
              <Text style={styles.cardTitle} numberOfLines={2}>
                {item.title}
              </Text>
              {item.company_name ? (
                <Text style={styles.companyTxt}>{item.company_name}</Text>
              ) : null}
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.location}</Text>
                <Text style={[styles.metaTxt, { marginLeft: spacing.sm }]}>
                  · {formatDate(item.start_date)} → {formatDate(item.end_date)}
                </Text>
              </View>
              {item.required_count > 1 && (
                <View style={styles.countBadge}>
                  <Ionicons name="people-outline" size={12} color={colors.onBrandSecondary} />
                  <Text style={styles.countBadgeTxt}>{item.required_count} postes</Text>
                </View>
              )}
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
  createBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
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
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    color: colors.onSurface,
    fontSize: 14,
  },
  chipRow: { height: 56, justifyContent: "center" },
  chipContent: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
    alignItems: "center",
  },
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
  chipSelected: {
    backgroundColor: colors.surfaceInverse,
    borderColor: colors.surfaceInverse,
  },
  chipTxt: { fontSize: 13, color: colors.onSurfaceTertiary, fontWeight: "600" },
  chipTxtSelected: { color: colors.onSurfaceInverse },
  list: { padding: spacing.lg, paddingTop: spacing.sm, gap: spacing.md },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectorChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  rate: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  cardTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 16, marginTop: 2 },
  companyTxt: { color: colors.onSurfaceTertiary, fontSize: 13 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaTxt: { color: colors.muted, fontSize: 12 },
  countBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 3,
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
    marginTop: 4,
  },
  countBadgeTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, textAlign: "center" },
});
