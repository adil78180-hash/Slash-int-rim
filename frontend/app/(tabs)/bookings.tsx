import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Application, Booking } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange } from "@/src/utils/format";

export default function BookingsTab() {
  const { user } = useAuth();
  const isCompany = user?.role === "company";
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const b = await api<Booking[]>("/bookings/me");
      setBookings(b);
      if (!isCompany) {
        const a = await api<Application[]>("/applications/me");
        setApplications(a);
      }
    } catch (e) {
      // ignore
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isCompany]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const statusColor = (s: string) => {
    if (s === "confirmed" || s === "accepted") return colors.success;
    if (s === "pending") return colors.warning;
    if (s === "rejected" || s === "cancelled") return colors.error;
    return colors.muted;
  };

  const statusLabel = (s: string) => {
    const map: Record<string, string> = {
      confirmed: "Confirmée",
      pending: "En attente",
      accepted: "Acceptée",
      rejected: "Refusée",
      cancelled: "Annulée",
      completed: "Terminée",
    };
    return map[s] || s;
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.title}>Réservations</Text>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={bookings}
          keyExtractor={(b) => b.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { setRefreshing(true); load(); }}
            />
          }
          ListHeaderComponent={
            <>
              {!isCompany && applications.length > 0 && (
                <View style={{ marginBottom: spacing.lg }}>
                  <Text style={styles.subTitle}>Mes candidatures ({applications.length})</Text>
                  {applications.map((a) => (
                    <View key={a.id} style={styles.appCard} testID={`application-${a.id}`}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {a.mission_title}
                        </Text>
                        <View style={styles.metaRow}>
                          <Ionicons name="location-outline" size={13} color={colors.muted} />
                          <Text style={styles.metaTxt}>{a.mission_location}</Text>
                        </View>
                      </View>
                      <View
                        style={[
                          styles.statusBadge,
                          { backgroundColor: statusColor(a.status) + "22" },
                        ]}
                      >
                        <View
                          style={[styles.statusDot, { backgroundColor: statusColor(a.status) }]}
                        />
                        <Text style={[styles.statusTxt, { color: statusColor(a.status) }]}>
                          {statusLabel(a.status)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
              {bookings.length > 0 && (
                <Text style={styles.subTitle}>
                  {isCompany ? "Mes réservations confirmées" : "Mes missions confirmées"}
                </Text>
              )}
            </>
          }
          ListEmptyComponent={
            applications.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="calendar-outline" size={40} color={colors.muted} />
                <Text style={styles.emptyTitle}>Aucune réservation</Text>
                <Text style={styles.emptyTxt}>
                  {isCompany
                    ? "Acceptez des candidatures pour les voir ici."
                    : "Postulez à des missions, vos réservations apparaîtront ici."}
                </Text>
              </View>
            ) : null
          }
          renderItem={({ item }) => (
            <View style={styles.card} testID={`booking-${item.id}`}>
              <View style={styles.cardTop}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {item.mission_title}
                </Text>
                <View
                  style={[
                    styles.statusBadge,
                    { backgroundColor: statusColor(item.status) + "22" },
                  ]}
                >
                  <View
                    style={[styles.statusDot, { backgroundColor: statusColor(item.status) }]}
                  />
                  <Text style={[styles.statusTxt, { color: statusColor(item.status) }]}>
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>
              <Text style={styles.partyTxt}>
                {isCompany
                  ? `Intérimaire : ${item.candidate_name || "—"}`
                  : `Entreprise : ${item.company_name || "—"}`}
              </Text>
              <View style={styles.metaRow}>
                <Ionicons name="time-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>
                  {formatDateRange(item.start_date, item.end_date)}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.location}</Text>
                <Text style={[styles.metaTxt, { marginLeft: spacing.sm }]}>
                  · {item.hourly_rate.toFixed(2)} €/h
                </Text>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.sm },
  title: { fontSize: 24, fontWeight: "700", color: colors.onSurface },
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  subTitle: { fontSize: 14, fontWeight: "700", color: colors.onSurfaceTertiary, marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: spacing.sm },
  cardTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 15, flex: 1 },
  partyTxt: { color: colors.onSurfaceTertiary, fontSize: 13 },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  metaTxt: { color: colors.muted, fontSize: 12 },
  appCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  statusBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusTxt: { fontSize: 11, fontWeight: "700" },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 16 },
  emptyTxt: { color: colors.muted, textAlign: "center", fontSize: 13 },
});
