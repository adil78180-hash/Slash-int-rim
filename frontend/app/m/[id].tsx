import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Constants from "expo-constants";
import { Mission } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatRate } from "@/src/utils/format";

// This screen is intentionally *public* (no auth). It fetches the mission via
// /api/public/missions/{id} which is unauthenticated and only serves open missions.
const RAW_BACKEND =
  (Constants.expoConfig?.extra?.EXPO_PUBLIC_BACKEND_URL as string | undefined) ||
  process.env.EXPO_PUBLIC_BACKEND_URL ||
  "";
const BACKEND_URL = RAW_BACKEND.replace(/\/$/, "");

export default function PublicMissionPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [mission, setMission] = useState<Mission | null>(null);
  const [commission, setCommission] = useState<number>(1.8);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const missionUrl = BACKEND_URL
        ? `${BACKEND_URL}/api/public/missions/${id}`
        : `/api/public/missions/${id}`;
      const settingsUrl = BACKEND_URL
        ? `${BACKEND_URL}/api/settings`
        : `/api/settings`;
      const [res, sres] = await Promise.all([fetch(missionUrl), fetch(settingsUrl)]);
      if (res.status === 404) {
        setError("Cette mission n'est plus disponible.");
        setMission(null);
      } else if (!res.ok) {
        setError("Impossible de charger la mission pour le moment.");
      } else {
        setMission((await res.json()) as Mission);
      }
      if (sres.ok) {
        const s = await sres.json();
        if (s.commission_coefficient && s.commission_coefficient >= 1) {
          setCommission(Number(s.commission_coefficient));
        }
      }
    } catch {
      setError("Vérifiez votre connexion internet.");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const goToApply = () => {
    // Route candidate through login/registration; after login they can apply.
    if (id) {
      router.push(`/(auth)/register?redirect=/mission/${id}`);
    } else {
      router.push("/(auth)/register");
    }
  };

  const goToLogin = () => {
    if (id) {
      router.push(`/(auth)/login?redirect=/mission/${id}`);
    } else {
      router.push("/(auth)/login");
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <Stack.Screen options={{ title: "Mission", headerShown: false }} />
      <View style={styles.brandBar}>
        <View style={styles.brandLogo}>
          <Text style={styles.brandLogoTxt}>S</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.brandName}>Slash Intérim</Text>
          <Text style={styles.brandTagline}>Missions près de chez vous</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brandPrimary} size="large" />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Ionicons name="alert-circle-outline" size={48} color={colors.muted} />
          <Text style={styles.errorTxt}>{error}</Text>
          <Pressable
            testID="pm-browse"
            onPress={() => router.replace("/(tabs)/missions")}
            style={styles.primaryBtn}
          >
            <Text style={styles.primaryBtnTxt}>Voir toutes les missions</Text>
          </Pressable>
        </View>
      ) : mission ? (
        <ScrollView contentContainerStyle={styles.scroll}>
          <View style={styles.sectorTag}>
            <Text style={styles.sectorTagTxt}>{mission.sector}</Text>
          </View>
          <Text style={styles.title} testID="pm-title">
            {mission.title}
          </Text>
          <Text style={styles.company}>
            {mission.company_name || "Entreprise partenaire"}
          </Text>

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <Ionicons name="location-outline" size={16} color={colors.brandPrimary} />
              <Text style={styles.metaTxt}>{mission.location}</Text>
            </View>
            <View style={styles.metaItem}>
              <Ionicons name="cash-outline" size={16} color={colors.brandPrimary} />
              <Text style={styles.metaTxt}>
                {formatRate(mission.hourly_rate / commission)} brut
              </Text>
            </View>
          </View>

          <Text style={styles.rateHint}>
            💡 Taux horaire brut estimé (avant charges salariales). Net ≈{" "}
            {formatRate((mission.hourly_rate / commission) * 0.78)}/h après charges.
          </Text>

          <View style={styles.dateCard}>
            <Ionicons name="calendar-outline" size={20} color={colors.brandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.dateLabel}>Dates</Text>
              <Text style={styles.dateValue}>
                {formatDateRange(mission.start_date, mission.end_date)}
              </Text>
            </View>
          </View>

          <Text style={styles.sectionTitle}>Description</Text>
          <Text style={styles.description}>{mission.description}</Text>

          {mission.requirements && mission.requirements.length > 0 && (
            <>
              <Text style={styles.sectionTitle}>Prérequis</Text>
              {mission.requirements.map((req, i) => (
                <View key={i} style={styles.reqRow}>
                  <Ionicons name="checkmark" size={16} color={colors.brandPrimary} />
                  <Text style={styles.reqTxt}>{req}</Text>
                </View>
              ))}
            </>
          )}

          <View style={styles.ctaBlock}>
            <Text style={styles.ctaHint}>
              Prêt·e à postuler ? Créez votre compte gratuit en 1 minute.
            </Text>
            <Pressable testID="pm-apply" onPress={goToApply} style={styles.primaryBtn}>
              <Ionicons name="rocket" size={18} color={colors.onBrandPrimary} />
              <Text style={styles.primaryBtnTxt}>Postuler à cette mission</Text>
            </Pressable>
            <Pressable testID="pm-login" onPress={goToLogin} style={styles.secondaryBtn}>
              <Text style={styles.secondaryBtnTxt}>J&apos;ai déjà un compte</Text>
            </Pressable>
          </View>

          <View style={styles.footer}>
            <Text style={styles.footerTxt}>
              Slash Intérim · Agence de mise à disposition de personnel intérimaire
            </Text>
          </View>
        </ScrollView>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  brandBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surfaceInverse,
  },
  brandLogo: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  brandLogoTxt: {
    fontSize: 24,
    fontWeight: "900",
    color: colors.onBrandPrimary,
  },
  brandName: { color: colors.onSurfaceInverse, fontSize: 16, fontWeight: "800" },
  brandTagline: { color: colors.onSurfaceInverse, opacity: 0.7, fontSize: 12 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: spacing.xl,
    gap: spacing.md,
  },
  errorTxt: { color: colors.onSurfaceTertiary, fontSize: 15, textAlign: "center" },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  sectorTag: {
    alignSelf: "flex-start",
    backgroundColor: colors.brandSecondary,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
  },
  sectorTagTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 12 },
  title: { fontSize: 24, fontWeight: "900", color: colors.onSurface },
  company: { fontSize: 15, color: colors.onSurfaceTertiary, fontWeight: "600" },
  metaRow: { flexDirection: "row", gap: spacing.md, flexWrap: "wrap" },
  metaItem: { flexDirection: "row", gap: 4, alignItems: "center" },
  metaTxt: { color: colors.onSurface, fontSize: 14, fontWeight: "600" },
  rateHint: {
    fontSize: 12,
    color: colors.onSurfaceTertiary,
    fontStyle: "italic",
    marginTop: -spacing.xs,
  },
  dateCard: {
    flexDirection: "row",
    gap: spacing.sm,
    alignItems: "center",
    padding: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dateLabel: { fontSize: 11, color: colors.muted, textTransform: "uppercase", fontWeight: "700" },
  dateValue: { fontSize: 14, color: colors.onSurface, fontWeight: "700", marginTop: 2 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.onSurfaceTertiary,
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: spacing.md,
  },
  description: { fontSize: 14, color: colors.onSurface, lineHeight: 22 },
  reqRow: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
  reqTxt: { flex: 1, color: colors.onSurface, fontSize: 14 },
  ctaBlock: {
    marginTop: spacing.lg,
    padding: spacing.lg,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  ctaHint: {
    color: colors.onSurfaceTertiary,
    fontSize: 13,
    textAlign: "center",
    marginBottom: spacing.sm,
  },
  primaryBtn: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
  },
  primaryBtnTxt: { color: colors.onBrandPrimary, fontWeight: "800", fontSize: 15 },
  secondaryBtn: {
    alignItems: "center",
    paddingVertical: 12,
  },
  secondaryBtnTxt: { color: colors.brandPrimary, fontWeight: "700", fontSize: 14 },
  footer: { marginTop: spacing.xl, alignItems: "center" },
  footerTxt: { color: colors.muted, fontSize: 11, textAlign: "center" },
});
