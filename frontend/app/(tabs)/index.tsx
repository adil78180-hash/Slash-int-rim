import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useAuth } from "@/src/context/AuthContext";
import { api, Booking, Mission } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDate, formatDateRange, formatRate } from "@/src/utils/format";

export default function Home() {
  const { user, commission } = useAuth();
  const [missions, setMissions] = useState<Mission[]>([]);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [m, b] = await Promise.all([
        api<Mission[]>("/missions"),
        api<Booking[]>("/bookings/me"),
      ]);
      setMissions(m);
      setBookings(b);
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const isCompany = user?.role === "company";
  const nextBooking = bookings.find((b) => new Date(b.start_date) > new Date()) || bookings[0];
  const earningsEstimate = bookings.reduce((sum, b) => {
    const hours =
      (new Date(b.end_date).getTime() - new Date(b.start_date).getTime()) / 1000 / 3600;
    return sum + Math.max(0, hours) * b.hourly_rate;
  }, 0);

  if (loading) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xxl }} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />
        }
      >
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.hello}>Bonjour 👋</Text>
            <Text style={styles.name} testID="home-greeting-name">
              {user?.full_name || user?.company_name || user?.email}
            </Text>
          </View>
          <View style={styles.roleBadge}>
            <Text style={styles.roleBadgeTxt}>
              {isCompany ? "Entreprise" : "Candidat"}
            </Text>
          </View>
        </View>

        {/* Stats */}
        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <Ionicons name="calendar" size={20} color={colors.brandPrimary} />
            <Text style={styles.statValue} testID="stat-bookings">
              {bookings.length}
            </Text>
            <Text style={styles.statLabel}>
              {isCompany ? "Réservations" : "Missions"}
            </Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons
              name={isCompany ? "people" : "cash"}
              size={20}
              color={colors.brandPrimary}
            />
            <Text style={styles.statValue} testID="stat-earnings">
              {isCompany ? bookings.length : `${Math.round(earningsEstimate)} €`}
            </Text>
            <Text style={styles.statLabel}>
              {isCompany ? "Intérimaires" : "Gains estimés"}
            </Text>
          </View>
          <View style={styles.statCard}>
            <Ionicons name="briefcase" size={20} color={colors.brandPrimary} />
            <Text style={styles.statValue} testID="stat-missions">
              {missions.length}
            </Text>
            <Text style={styles.statLabel}>Missions ouvertes</Text>
          </View>
        </View>

        {/* Next mission */}
        <Text style={styles.sectionTitle}>
          {isCompany ? "Prochaine réservation" : "Prochaine mission"}
        </Text>
        {nextBooking ? (
          <Pressable
            testID="next-booking-card"
            onPress={() => router.push("/(tabs)/bookings")}
            style={styles.featureCard}
          >
            <View style={styles.featureIcon}>
              <Ionicons name="calendar" size={22} color={colors.onBrandPrimary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.featureTitle}>{nextBooking.mission_title}</Text>
              <Text style={styles.featureSub}>
                {formatDateRange(nextBooking.start_date, nextBooking.end_date)}
              </Text>
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={13} color={colors.muted} />
                <Text style={styles.metaTxt}>{nextBooking.location}</Text>
                <Text style={[styles.metaTxt, { marginLeft: spacing.sm }]}>
                  · {nextBooking.hourly_rate.toFixed(2)} €/h
                </Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ) : (
          <View style={styles.emptyCard}>
            <Ionicons name="calendar-outline" size={28} color={colors.muted} />
            <Text style={styles.emptyTxt}>
              {isCompany
                ? "Aucune réservation pour le moment"
                : "Aucune mission planifiée"}
            </Text>
          </View>
        )}

        {/* Recommended missions */}
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>
            {isCompany ? "Toutes les missions" : "Missions recommandées"}
          </Text>
          <Pressable onPress={() => router.push("/(tabs)/missions")} testID="see-all-link">
            <Text style={styles.seeAll}>Voir tout</Text>
          </Pressable>
        </View>

        {missions.slice(0, 5).map((m) => (
          <Pressable
            key={m.id}
            testID={`home-mission-${m.id}`}
            onPress={() => router.push(`/mission/${m.id}`)}
            style={styles.missionCard}
          >
            <View style={styles.missionTop}>
              <View style={styles.sectorChip}>
                <Text style={styles.sectorChipTxt}>{m.sector}</Text>
              </View>
              <Text style={styles.rate}>{formatRate(m.hourly_rate, !isCompany, commission)}</Text>
            </View>
            <Text style={styles.missionTitle} numberOfLines={2}>
              {m.title}
            </Text>
            <View style={styles.metaRow}>
              <Ionicons name="location-outline" size={13} color={colors.muted} />
              <Text style={styles.metaTxt}>{m.location}</Text>
              <Text style={[styles.metaTxt, { marginLeft: spacing.sm }]}>
                · {formatDate(m.start_date)}
              </Text>
            </View>
          </Pressable>
        ))}

        {isCompany && (
          <Pressable
            testID="home-create-mission-btn"
            style={styles.createBtn}
            onPress={() => router.push("/create-mission")}
          >
            <Ionicons name="add" size={20} color={colors.onBrandPrimary} />
            <Text style={styles.createBtnTxt}>Publier une mission</Text>
          </Pressable>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.lg },
  headerRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  hello: { color: colors.muted, fontSize: 14 },
  name: { color: colors.onSurface, fontSize: 22, fontWeight: "700", marginTop: 2 },
  roleBadge: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  roleBadgeTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 12 },
  statsRow: { flexDirection: "row", gap: spacing.sm },
  statCard: {
    flex: 1,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  statValue: { color: colors.onSurface, fontWeight: "800", fontSize: 18, marginTop: spacing.xs },
  statLabel: { color: colors.muted, fontSize: 11 },
  sectionTitle: { fontSize: 18, fontWeight: "700", color: colors.onSurface },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  seeAll: { color: colors.brandPrimary, fontSize: 13, fontWeight: "600" },
  featureCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.brandTertiary,
  },
  featureIcon: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.brandPrimary,
    alignItems: "center",
    justifyContent: "center",
  },
  featureTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 15 },
  featureSub: { color: colors.onSurfaceTertiary, fontSize: 13, marginTop: 2 },
  emptyCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.xl,
    alignItems: "center",
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyTxt: { color: colors.muted, fontSize: 14 },
  missionCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  missionTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  sectorChip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  sectorChipTxt: { color: colors.onBrandSecondary, fontSize: 11, fontWeight: "700" },
  rate: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  missionTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 15, marginTop: 2 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 2 },
  metaTxt: { color: colors.muted, fontSize: 12 },
  createBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    backgroundColor: colors.brandPrimary,
    paddingVertical: 14,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  createBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 15 },
});
