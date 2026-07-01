import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  Platform,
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
import { formatDate, formatRate, estimateMissionSalary, formatEuros } from "@/src/utils/format";
import { distanceBetween, formatDistance } from "@/src/utils/geo";

const SECTOR_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  Restauration: "restaurant-outline",
  Hôtellerie: "bed-outline",
  Logistique: "cube-outline",
  BTP: "construct-outline",
  Industrie: "build-outline",
  Vente: "cart-outline",
  Santé: "medkit-outline",
  Événementiel: "musical-notes-outline",
  Nettoyage: "sparkles-outline",
  Sécurité: "shield-checkmark-outline",
  Administratif: "document-text-outline",
};

function daysBetween(a: string, b: string): number {
  const da = new Date(a);
  const db = new Date(b);
  const diff = (db.getTime() - da.getTime()) / (1000 * 60 * 60 * 24);
  return Math.max(0, Math.round(diff));
}

function durationLabel(start: string, end: string): string {
  const days = daysBetween(start, end) + 1;
  if (days <= 1) return "1 jour";
  if (days < 7) return `${days} jours`;
  const weeks = Math.round(days / 7);
  if (weeks === 1) return "1 semaine";
  if (weeks < 4) return `${weeks} semaines`;
  const months = Math.round(days / 30);
  if (months === 1) return "1 mois";
  return `${months} mois`;
}

function urgencyLabel(start: string): { label: string; tone: "hot" | "warm" | null } {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const s = new Date(start);
  s.setHours(0, 0, 0, 0);
  const days = Math.round((s.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
  if (days < 0) return { label: "En cours", tone: "warm" };
  if (days === 0) return { label: "Commence aujourd'hui", tone: "hot" };
  if (days === 1) return { label: "Commence demain", tone: "hot" };
  if (days <= 3) return { label: `Dans ${days} jours`, tone: "hot" };
  if (days <= 7) return { label: `Dans ${days} jours`, tone: "warm" };
  return { label: "", tone: null };
}

function isNewMission(created_at?: string): boolean {
  if (!created_at) return false;
  const c = new Date(created_at);
  return Date.now() - c.getTime() < 48 * 60 * 60 * 1000; // < 48h
}

export default function MissionsTab() {
  const { user, commission, dailyHours } = useAuth();
  const isCompany = user?.role === "company";
  const [missions, setMissions] = useState<Mission[]>([]);
  const [sector, setSector] = useState<string>("Tous");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const candidateCity = user?.city || null;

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

  // Sort: candidate sees nearest missions first (when city known), then by urgency.
  const sorted = useMemo(() => {
    if (isCompany) return missions;
    const enriched = missions.map((m) => ({
      m,
      dist: distanceBetween(candidateCity, m.location),
    }));
    enriched.sort((a, b) => {
      const da = a.dist ?? 1e9;
      const db = b.dist ?? 1e9;
      if (da !== db) return da - db;
      return new Date(a.m.start_date).getTime() - new Date(b.m.start_date).getTime();
    });
    return enriched.map((e) => e.m);
  }, [missions, candidateCity, isCompany]);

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
          data={isCompany ? missions : sorted}
          keyExtractor={(m) => m.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
            />
          }
          ListHeaderComponent={
            !isCompany && sorted.length > 0 ? (
              <Text style={styles.resultCount}>
                {sorted.length} mission{sorted.length > 1 ? "s" : ""}
                {candidateCity ? ` près de ${candidateCity}` : ""}
              </Text>
            ) : null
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
          renderItem={({ item }) => {
            const dist = isCompany ? null : distanceBetween(candidateCity, item.location);
            const distLabel = formatDistance(dist);
            const urgency = urgencyLabel(item.start_date);
            const fresh = isNewMission(item.created_at);
            const sectorIcon = SECTOR_ICONS[item.sector] || "briefcase-outline";
            return (
              <Pressable
                testID={`mission-card-${item.id}`}
                onPress={() => router.push(`/mission/${item.id}`)}
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
              >
                {/* Top: avatar + meta */}
                <View style={styles.cardTopRow}>
                  <View style={styles.avatarCircle}>
                    <Ionicons name={sectorIcon} size={22} color={colors.onBrandPrimary} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View style={styles.titleRow}>
                      <Text style={styles.cardTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                    </View>
                    {item.company_name ? (
                      <Text style={styles.companyTxt} numberOfLines={1}>
                        {item.company_name}
                      </Text>
                    ) : null}
                  </View>
                </View>

                {/* Badges row */}
                <View style={styles.badgeRow}>
                  <View style={styles.sectorChip}>
                    <Text style={styles.sectorChipTxt}>{item.sector}</Text>
                  </View>
                  {fresh && (
                    <View style={[styles.tag, styles.tagNew]}>
                      <View style={styles.dotNew} />
                      <Text style={styles.tagNewTxt}>Nouveau</Text>
                    </View>
                  )}
                  {urgency.tone === "hot" && (
                    <View style={[styles.tag, styles.tagHot]}>
                      <Ionicons name="flame" size={11} color="#9A3412" />
                      <Text style={styles.tagHotTxt}>{urgency.label}</Text>
                    </View>
                  )}
                  {urgency.tone === "warm" && (
                    <View style={[styles.tag, styles.tagWarm]}>
                      <Text style={styles.tagWarmTxt}>{urgency.label}</Text>
                    </View>
                  )}
                  {item.required_count > 1 && (
                    <View style={[styles.tag, styles.tagNeutral]}>
                      <Ionicons name="people-outline" size={11} color={colors.onSurfaceTertiary} />
                      <Text style={styles.tagNeutralTxt}>{item.required_count} postes</Text>
                    </View>
                  )}
                </View>

                {/* Info rows */}
                <View style={styles.infoRow}>
                  <Ionicons name="location-outline" size={14} color={colors.muted} />
                  <Text style={styles.infoTxt} numberOfLines={1}>
                    {item.location}
                    {distLabel ? `  ·  ${distLabel}` : ""}
                  </Text>
                </View>
                <View style={styles.infoRow}>
                  <Ionicons name="calendar-outline" size={14} color={colors.muted} />
                  <Text style={styles.infoTxt}>
                    {formatDate(item.start_date)} → {formatDate(item.end_date)}
                    {"  ·  "}
                    {durationLabel(item.start_date, item.end_date)}
                  </Text>
                </View>

                {/* Footer: rate + total + CTA */}
                <View style={styles.cardFooter}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rateBig}>
                      {formatRate(item.hourly_rate, !isCompany, commission)}
                    </Text>
                    {(() => {
                      const est = estimateMissionSalary(
                        item.start_date,
                        item.end_date,
                        item.hourly_rate,
                        commission,
                        dailyHours,
                      );
                      if (est.hours <= 0) {
                        return <Text style={styles.rateLabel}>par heure</Text>;
                      }
                      const total = isCompany ? est.totalGross : est.totalNet;
                      const totalLabel = isCompany ? "brut total" : "net total";
                      return (
                        <View style={styles.totalEarn}>
                          <Ionicons name="wallet-outline" size={12} color={colors.success} />
                          <Text style={styles.totalEarnTxt}>
                            ≈ {formatEuros(total)} {totalLabel}
                          </Text>
                        </View>
                      );
                    })()}
                  </View>
                  <View style={styles.ctaPill}>
                    <Text style={styles.ctaPillTxt}>Voir</Text>
                    <Ionicons name="arrow-forward" size={14} color={colors.onBrandPrimary} />
                  </View>
                </View>
              </Pressable>
            );
          }}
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
  resultCount: {
    fontSize: 12,
    color: colors.muted,
    fontWeight: "600",
    marginBottom: spacing.sm,
  },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
    marginBottom: spacing.md,
    elevation: 1,
    ...Platform.select({
      ios: {
        shadowColor: "#000",
        shadowOpacity: 0.04,
        shadowOffset: { width: 0, height: 2 },
        shadowRadius: 6,
      },
      web: { boxShadow: "0 2px 6px rgba(0,0,0,0.04)" } as any,
      default: {},
    }),
  },
  cardPressed: { opacity: 0.85, transform: [{ scale: 0.99 }] },
  cardTopRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: spacing.xs },
  cardTitle: {
    color: colors.onSurface,
    fontWeight: "800",
    fontSize: 16,
    flex: 1,
    lineHeight: 20,
  },
  companyTxt: { color: colors.onSurfaceTertiary, fontSize: 13, fontWeight: "500" },

  badgeRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 },
  sectorChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  tagNew: { backgroundColor: "#DCFCE7" },
  dotNew: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#16A34A" },
  tagNewTxt: { color: "#15803D", fontSize: 11, fontWeight: "700" },
  tagHot: { backgroundColor: "#FED7AA" },
  tagHotTxt: { color: "#9A3412", fontSize: 11, fontWeight: "700" },
  tagWarm: { backgroundColor: colors.surfaceTertiary },
  tagWarmTxt: { color: colors.onSurfaceTertiary, fontSize: 11, fontWeight: "600" },
  tagNeutral: {
    backgroundColor: colors.surfaceTertiary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tagNeutralTxt: { color: colors.onSurfaceTertiary, fontSize: 11, fontWeight: "600" },

  infoRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  infoTxt: { color: colors.onSurfaceTertiary, fontSize: 13, flex: 1 },

  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  rateBig: { color: colors.onSurface, fontWeight: "800", fontSize: 20 },
  rateLabel: { color: colors.muted, fontSize: 11, marginTop: -2 },
  totalEarn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  totalEarnTxt: { color: colors.success, fontSize: 12, fontWeight: "700" },
  ctaPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  ctaPillTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },

  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, textAlign: "center" },
});
