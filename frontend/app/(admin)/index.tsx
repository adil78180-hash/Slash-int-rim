import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  Pressable,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, API_BASE_URL } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { BarChart } from "@/src/components/BarChart";

const BACKEND_URL = API_BASE_URL || "(non configuré)";

type Stats = {
  users: { candidates: number; companies: number; admins: number; active: number; inactive: number; total: number };
  missions: { open: number; suspended: number; closed: number; total: number };
  applications: { pending: number; accepted: number; rejected: number; total: number };
  bookings: { total: number };
  revenue: { gross: number; commission: number; currency: string };
  scope?: { is_scoped: boolean; sectors: string[]; cities: string[] };
};

type TrendDay = { date: string; count: number };
type Trends = { days: number; registrations: TrendDay[]; missions: TrendDay[]; applications: TrendDay[]; bookings: TrendDay[] };

type TopItem = { sector?: string; city?: string; count: number };

export default function AdminDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState<Stats | null>(null);
  const [trends, setTrends] = useState<Trends | null>(null);
  const [days, setDays] = useState(7);
  const [topSectors, setTopSectors] = useState<TopItem[]>([]);
  const [topCities, setTopCities] = useState<TopItem[]>([]);
  const [trendKey, setTrendKey] = useState<"registrations" | "missions" | "applications" | "bookings">("missions");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  const [stripe, setStripe] = useState<{ total_paid_eur: number; pending_eur: number; counts: Record<string, number> } | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, t, ts, tc, sp] = await Promise.all([
        api<Stats>("/admin/stats"),
        api<Trends>(`/admin/trends?days=${days}`),
        api<{ items: TopItem[] }>("/admin/top-sectors"),
        api<{ items: TopItem[] }>("/admin/top-cities"),
        api<any>("/admin/payments/stats").catch(() => null),
      ]);
      setStats(s);
      setTrends(t);
      setTopSectors(ts.items);
      setTopCities(tc.items);
      setStripe(sp);
    } catch {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [days]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xxl }} />
      </SafeAreaView>
    );
  }

  const trendData = trends ? trends[trendKey] : [];
  const trendLabels: Record<string, string> = {
    registrations: "Inscriptions",
    missions: "Missions",
    applications: "Candidatures",
    bookings: "Réservations",
  };

  const maxTop = Math.max(1, ...topSectors.map((s) => s.count));
  const maxCity = Math.max(1, ...topCities.map((s) => s.count));

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />
        }
      >
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.hello}>Tableau de bord</Text>
            <Text style={styles.name} testID="admin-greeting">
              {user?.full_name || user?.email}
            </Text>
          </View>
          <View style={styles.adminBadge}>
            <Ionicons name="shield-checkmark" size={14} color={colors.onBrandPrimary} />
            <Text style={styles.adminBadgeTxt}>ADMIN</Text>
          </View>
        </View>

        {stats?.scope?.is_scoped && (
          <View style={styles.scopeBanner} testID="scope-banner">
            <Ionicons name="locate" size={16} color={colors.onBrandSecondary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.scopeBannerTitle}>Périmètre limité</Text>
              <Text style={styles.scopeBannerSub} numberOfLines={2}>
                {(stats.scope.sectors.length > 0
                  ? `Secteurs : ${stats.scope.sectors.join(", ")}`
                  : "") +
                  (stats.scope.sectors.length && stats.scope.cities.length ? " · " : "") +
                  (stats.scope.cities.length > 0
                    ? `Villes : ${stats.scope.cities.join(", ")}`
                    : "")}
              </Text>
            </View>
          </View>
        )}

        {/* Debug panel — helps diagnose data mismatch between environments */}
        <Pressable
          onPress={() => setDebugOpen((v) => !v)}
          style={styles.debugCard}
          testID="debug-toggle"
        >
          <Ionicons name="hardware-chip-outline" size={14} color={colors.muted} />
          <Text style={styles.debugTitle}>
            Environnement · {debugOpen ? "Masquer" : "Afficher"}
          </Text>
          <Ionicons
            name={debugOpen ? "chevron-up" : "chevron-down"}
            size={14}
            color={colors.muted}
          />
        </Pressable>
        {debugOpen && (
          <View style={styles.debugBody} testID="debug-panel">
            <DebugRow label="Backend API" value={BACKEND_URL} />
            <DebugRow label="Plateforme" value={`${Platform.OS} · ${Platform.Version}`} />
            <DebugRow label="Utilisateur connecté" value={user?.email || "—"} />
            <DebugRow label="ID utilisateur" value={user?.id?.slice(0, 8) + "…" || "—"} />
            <DebugRow
              label="Utilisateurs vus par ce backend"
              value={`${stats?.users.total ?? 0} total · ${stats?.users.candidates ?? 0} candidats · ${stats?.users.companies ?? 0} entreprises · ${stats?.users.admins ?? 0} admins`}
            />
            <DebugRow
              label="Périmètre appliqué"
              value={
                stats?.scope?.is_scoped
                  ? `sectors=${JSON.stringify(stats.scope.sectors)} · cities=${JSON.stringify(stats.scope.cities)}`
                  : "aucun (super admin)"
              }
            />
            <Text style={styles.debugHint}>
              Si ce chiffre diffère entre app mobile et preview web, les deux ne
              pointent pas vers le même backend. Vérifiez EXPO_PUBLIC_BACKEND_URL.
            </Text>
          </View>
        )}

        {/* KPI grid */}
        <View style={styles.kpiGrid}>
          <KpiCard
            icon="people"
            label="Utilisateurs"
            value={stats?.users.total ?? 0}
            sub={`${stats?.users.candidates ?? 0} candidats · ${stats?.users.companies ?? 0} entreprises`}
            testID="kpi-users"
          />
          <KpiCard
            icon="briefcase"
            label="Missions ouvertes"
            value={stats?.missions.open ?? 0}
            sub={`${stats?.missions.total ?? 0} au total`}
            testID="kpi-missions"
          />
          <KpiCard
            icon="document-text"
            label="Candidatures"
            value={stats?.applications.total ?? 0}
            sub={`${stats?.applications.pending ?? 0} en attente`}
            testID="kpi-applications"
          />
          <KpiCard
            icon="calendar"
            label="Réservations"
            value={stats?.bookings.total ?? 0}
            sub="confirmées"
            testID="kpi-bookings"
          />
        </View>

        {/* Revenue card */}
        <View style={styles.revenueCard} testID="kpi-revenue">
          <View style={styles.revenueLeft}>
            <Text style={styles.revenueLabel}>Chiffre d&apos;affaires brut</Text>
            <Text style={styles.revenueValue}>
              {(stats?.revenue.gross ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €
            </Text>
            <Text style={styles.revenueSub}>
              Commission (12 %) : {(stats?.revenue.commission ?? 0).toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €
            </Text>
          </View>
          <View style={styles.revenueIcon}>
            <Ionicons name="trending-up" size={32} color={colors.onBrandPrimary} />
          </View>
        </View>

        {/* Stripe widget */}
        <Pressable
          onPress={() => router.push("/admin-stripe")}
          style={stripeStyles.card}
          testID="kpi-stripe"
        >
          <View style={stripeStyles.iconBox}>
            <Ionicons name="card" size={22} color="#fff" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={stripeStyles.label}>Paiements Stripe</Text>
            <Text style={stripeStyles.value}>
              {(stripe?.total_paid_eur ?? 0).toLocaleString("fr-FR")} €
            </Text>
            <Text style={stripeStyles.sub}>
              {stripe?.counts?.succeeded ?? 0} payés · {(stripe?.pending_eur ?? 0).toFixed(2)} € en attente
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </Pressable>

        {/* Presentation & simulator public link */}
        <Pressable
          onPress={() => router.push("/entreprises")}
          style={presentationStyles.card}
          testID="kpi-presentation"
        >
          <View style={presentationStyles.iconBox}>
            <Ionicons name="megaphone" size={22} color={colors.onBrandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={presentationStyles.label}>Page prospects entreprises</Text>
            <Text style={presentationStyles.value}>Présentation & simulateur</Text>
            <Text style={presentationStyles.sub}>
              Lien public à partager · /entreprises
            </Text>
          </View>
          <Ionicons name="share-social-outline" size={18} color={colors.brandPrimary} />
        </Pressable>

        {/* Candidate presentation public link */}
        <Pressable
          onPress={() => router.push("/interimaires")}
          style={presentationStyles.card}
          testID="kpi-presentation-candidate"
        >
          <View style={presentationStyles.iconBox}>
            <Ionicons name="people" size={22} color={colors.onBrandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={presentationStyles.label}>Page prospects intérimaires</Text>
            <Text style={presentationStyles.value}>Présentation & estimateur</Text>
            <Text style={presentationStyles.sub}>
              Lien public à partager · /interimaires
            </Text>
          </View>
          <Ionicons name="share-social-outline" size={18} color={colors.brandPrimary} />
        </Pressable>

        {/* Quick actions */}
        <View style={styles.quickRow}>
          <Pressable
            testID="quick-create-candidate"
            style={styles.quickBtn}
            onPress={() => router.push("/admin-create-user?role=candidate")}
          >
            <Ionicons name="person-add" size={20} color={colors.brandPrimary} />
            <Text style={styles.quickTxt}>Nouvel intérimaire</Text>
          </Pressable>
          <Pressable
            testID="quick-create-company"
            style={styles.quickBtn}
            onPress={() => router.push("/admin-create-user?role=company")}
          >
            <Ionicons name="business" size={20} color={colors.brandPrimary} />
            <Text style={styles.quickTxt}>Nouvelle entreprise</Text>
          </Pressable>
          <Pressable
            testID="quick-create-admin"
            style={styles.quickBtn}
            onPress={() => router.push("/admin-create-user?role=admin")}
          >
            <Ionicons name="shield-checkmark" size={20} color={colors.brandPrimary} />
            <Text style={styles.quickTxt}>Ajouter admin</Text>
          </Pressable>
        </View>

        {/* Trend chart */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Tendance</Text>
            <View style={styles.daysToggle}>
              {[7, 30].map((d) => (
                <Pressable
                  key={d}
                  testID={`days-${d}`}
                  onPress={() => setDays(d)}
                  style={[styles.daysBtn, days === d && styles.daysBtnActive]}
                >
                  <Text style={[styles.daysBtnTxt, days === d && styles.daysBtnTxtActive]}>
                    {d}j
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.trendChips}
          >
            {(Object.keys(trendLabels) as (keyof typeof trendLabels)[]).map((k) => {
              const sel = trendKey === k;
              return (
                <Pressable
                  key={k}
                  testID={`trend-${k}`}
                  onPress={() => setTrendKey(k as any)}
                  style={[styles.chip, sel && styles.chipSelected]}
                >
                  <Text style={[styles.chipTxt, sel && styles.chipTxtSelected]}>
                    {trendLabels[k]}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <BarChart data={trendData} height={140} testID="trend-chart" />
        </View>

        {/* Top sectors */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Top secteurs</Text>
          {topSectors.length === 0 ? (
            <Text style={styles.emptyTxt}>Pas encore de données.</Text>
          ) : (
            topSectors.map((s, i) => (
              <View key={i} style={styles.rankRow} testID={`top-sector-${i}`}>
                <Text style={styles.rankIdx}>{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rankLabel}>{s.sector}</Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${(s.count / maxTop) * 100}%`, backgroundColor: colors.brandPrimary },
                      ]}
                    />
                  </View>
                </View>
                <Text style={styles.rankCount}>{s.count}</Text>
              </View>
            ))
          )}
        </View>

        {/* Top cities */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Top villes</Text>
          {topCities.length === 0 ? (
            <Text style={styles.emptyTxt}>Pas encore de données.</Text>
          ) : (
            topCities.map((c, i) => (
              <View key={i} style={styles.rankRow} testID={`top-city-${i}`}>
                <Text style={styles.rankIdx}>{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rankLabel}>{c.city}</Text>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        { width: `${(c.count / maxCity) * 100}%`, backgroundColor: colors.success },
                      ]}
                    />
                  </View>
                </View>
                <Text style={styles.rankCount}>{c.count}</Text>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function KpiCard({
  icon,
  label,
  value,
  sub,
  testID,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: number;
  sub: string;
  testID?: string;
}) {
  return (
    <View style={styles.kpiCard} testID={testID}>
      <Ionicons name={icon} size={18} color={colors.brandPrimary} />
      <Text style={styles.kpiValue}>{value.toLocaleString("fr-FR")}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
      <Text style={styles.kpiSub} numberOfLines={2}>
        {sub}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  headerRow: { flexDirection: "row", alignItems: "center" },
  hello: { color: colors.muted, fontSize: 13 },
  name: { color: colors.onSurface, fontSize: 22, fontWeight: "700", marginTop: 2 },
  adminBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  adminBadgeTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 10, letterSpacing: 0.5 },
  scopeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderLeftWidth: 3,
    borderLeftColor: colors.brandPrimary,
  },
  scopeBannerTitle: { color: colors.onBrandSecondary, fontWeight: "800", fontSize: 12 },
  scopeBannerSub: { color: colors.onBrandSecondary, fontSize: 12, marginTop: 2 },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
  kpiCard: {
    width: "48%",
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 2,
  },
  kpiValue: { color: colors.onSurface, fontWeight: "800", fontSize: 22, marginTop: 4 },
  kpiLabel: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  kpiSub: { color: colors.muted, fontSize: 11, marginTop: 2 },
  revenueCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.lg,
  },
  revenueLeft: { flex: 1, gap: 4 },
  revenueLabel: { color: colors.brandTertiary, fontSize: 12, fontWeight: "600" },
  revenueValue: { color: colors.onBrandPrimary, fontSize: 28, fontWeight: "800" },
  revenueSub: { color: colors.brandTertiary, fontSize: 12 },
  revenueIcon: {
    width: 48,
    height: 48,
    borderRadius: radius.md,
    backgroundColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  quickRow: { flexDirection: "row", gap: spacing.sm },
  quickBtn: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
  },
  quickTxt: {
    color: colors.onSurface,
    fontSize: 11,
    fontWeight: "700",
    textAlign: "center",
  },
  section: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectionTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 16 },
  daysToggle: { flexDirection: "row", backgroundColor: colors.surfaceTertiary, borderRadius: radius.pill, padding: 3 },
  daysBtn: { paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill },
  daysBtnActive: { backgroundColor: colors.surfaceInverse },
  daysBtnTxt: { color: colors.onSurfaceTertiary, fontSize: 11, fontWeight: "700" },
  daysBtnTxtActive: { color: colors.onSurfaceInverse },
  trendChips: { gap: spacing.sm, paddingVertical: spacing.xs },
  chip: {
    height: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: "center",
    flexShrink: 0,
  },
  chipSelected: { backgroundColor: colors.surfaceInverse, borderColor: colors.surfaceInverse },
  chipTxt: { fontSize: 12, color: colors.onSurfaceTertiary, fontWeight: "600" },
  chipTxtSelected: { color: colors.onSurfaceInverse },
  rankRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  rankIdx: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.surfaceTertiary,
    color: colors.onSurface,
    textAlign: "center",
    lineHeight: 22,
    fontWeight: "700",
    fontSize: 11,
    overflow: "hidden",
  },
  rankLabel: { color: colors.onSurface, fontSize: 13, fontWeight: "600" },
  barTrack: {
    height: 6,
    backgroundColor: colors.surfaceTertiary,
    borderRadius: 3,
    overflow: "hidden",
    marginTop: 4,
  },
  barFill: { height: "100%", borderRadius: 3 },
  rankCount: { color: colors.onSurface, fontWeight: "700", fontSize: 13, minWidth: 24, textAlign: "right" },
  emptyTxt: { color: colors.muted, fontSize: 13, fontStyle: "italic" },
  debugCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  debugTitle: {
    flex: 1,
    color: colors.onSurfaceTertiary,
    fontSize: 11,
    fontWeight: "700",
  },
  debugBody: {
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
    gap: 6,
  },
  debugRow: { flexDirection: "row", gap: spacing.sm },
  debugRowLabel: { color: colors.muted, fontSize: 11, fontWeight: "700", minWidth: 130 },
  debugRowValue: { flex: 1, color: colors.onSurface, fontSize: 11, fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }) },
  debugHint: {
    color: colors.warning,
    fontSize: 11,
    fontStyle: "italic",
    marginTop: 6,
  },
});

function DebugRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.debugRow}>
      <Text style={styles.debugRowLabel}>{label}</Text>
      <Text style={styles.debugRowValue} selectable>
        {value}
      </Text>
    </View>
  );
}

const stripeStyles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.md,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "#635BFF",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { color: colors.muted, fontSize: 11, fontWeight: "700", textTransform: "uppercase" },
  value: { color: colors.onSurface, fontSize: 20, fontWeight: "800", marginTop: 2 },
  sub: { color: colors.onSurfaceTertiary, fontSize: 11, marginTop: 2 },
});

const presentationStyles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.brandSecondary,
    borderWidth: 1,
    borderColor: colors.brandPrimary,
    marginBottom: spacing.md,
  },
  iconBox: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  label: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700", textTransform: "uppercase" },
  value: { color: colors.onSurface, fontSize: 16, fontWeight: "800", marginTop: 2 },
  sub: { color: colors.onSurfaceTertiary, fontSize: 11, marginTop: 2 },
});
