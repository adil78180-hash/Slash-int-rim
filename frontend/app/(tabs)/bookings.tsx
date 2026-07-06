import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Application, Booking } from "@/src/api/client";
import { useAuth } from "@/src/context/AuthContext";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatDateTime } from "@/src/utils/format";

export default function BookingsTab() {
  const { user } = useAuth();
  const isCompany = user?.role === "company";
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [applications, setApplications] = useState<Application[]>([]);
  const [earnings, setEarnings] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const handleCancelBooking = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api(`/bookings/${cancelTarget.id}/cancel`, {
        method: "POST",
        body: { reason: cancelReason.trim() || null },
      });
      setCancelTarget(null);
      setCancelReason("");
      await load();
      showToast("Réservation annulée");
    } catch (e: any) {
      showToast(e.message || "Erreur");
    } finally {
      setCancelling(false);
    }
  };

  const load = useCallback(async () => {
    try {
      const b = await api<Booking[]>("/bookings/me");
      setBookings(b);
      if (!isCompany) {
        const a = await api<Application[]>("/applications/me");
        setApplications(a);
        try {
          const e = await api<any>("/candidate/earnings");
          setEarnings(e);
        } catch {}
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
              {!isCompany && earnings && (
                <View style={styles.earningsCard} testID="earnings-card">
                  <Text style={styles.earningsLabel}>Solde disponible</Text>
                  <Text style={styles.earningsValue} testID="earnings-balance">
                    {(earnings.available_balance ?? 0).toLocaleString("fr-FR", {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })} €
                  </Text>
                  <Text style={styles.earningsHint}>
                    Net estimé du mois en cours (≈78 % du brut, hors IFM/CP).
                  </Text>
                  <View style={styles.earningsRow}>
                    <View style={styles.earningsCol}>
                      <Text style={styles.earningsSmallLabel}>Brut estimé du mois</Text>
                      <Text style={styles.earningsSmallValue} testID="earnings-month-brut">
                        {(earnings.current_month?.brut ?? 0).toLocaleString("fr-FR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })} €
                      </Text>
                    </View>
                    <View style={styles.earningsCol}>
                      <Text style={styles.earningsSmallLabel}>Cumul total brut</Text>
                      <Text style={styles.earningsSmallValue} testID="earnings-all-brut">
                        {(earnings.all_time?.brut ?? 0).toLocaleString("fr-FR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })} €
                      </Text>
                    </View>
                  </View>
                  {earnings.current_month?.by_company?.length > 0 && (
                    <View style={styles.earningsBreakdown}>
                      <Text style={styles.earningsBreakdownTitle}>Par entreprise (ce mois)</Text>
                      {earnings.current_month.by_company.map((c: any, i: number) => (
                        <View key={i} style={styles.earningsBreakdownRow} testID={`earn-co-${i}`}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.earningsCompany}>{c.company}</Text>
                            <Text style={styles.earningsCompanyMeta}>
                              {c.count} mission{c.count > 1 ? "s" : ""} · {c.hours.toFixed(1)}h
                            </Text>
                          </View>
                          <Text style={styles.earningsCompanyAmount}>
                            {c.brut.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              )}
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

              {item.status === "cancelled" && (
                <View style={styles.cancelInfo}>
                  <Text style={styles.cancelInfoLabel}>
                    Annulée
                    {item.cancelled_by_role
                      ? ` par ${
                          item.cancelled_by_role === "admin"
                            ? "l'admin"
                            : item.cancelled_by_role === "company"
                            ? "l'entreprise"
                            : "l'intérimaire"
                        }`
                      : ""}
                    {item.cancelled_at ? ` · ${formatDateTime(item.cancelled_at)}` : ""}
                  </Text>
                  {item.cancel_reason ? (
                    <Text style={styles.cancelInfoReason}>Motif : {item.cancel_reason}</Text>
                  ) : null}
                </View>
              )}

              {item.status === "confirmed" && (
                <Pressable
                  onPress={() => {
                    setCancelReason("");
                    setCancelTarget(item);
                  }}
                  style={styles.cancelBtn}
                  testID={`cancel-booking-${item.id}`}
                >
                  <Ionicons name="close-circle-outline" size={16} color={colors.error} />
                  <Text style={styles.cancelBtnTxt}>Annuler la réservation</Text>
                </Pressable>
              )}
            </View>
          )}
        />
      )}

      {/* Cancel modal */}
      <Modal
        transparent
        animationType="fade"
        visible={!!cancelTarget}
        onRequestClose={() => setCancelTarget(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => (cancelling ? null : setCancelTarget(null))}
        >
          <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>Annuler la réservation</Text>
            <Text style={styles.modalSub}>
              {cancelTarget?.mission_title}
            </Text>
            <Text style={styles.modalWarning}>
              {isCompany
                ? "L'intérimaire ne pourra plus effectuer cette mission. Cette action est irréversible."
                : "Vous ne pourrez plus effectuer cette mission. Cette action est irréversible."}
            </Text>
            <Text style={styles.modalLabel}>Motif (optionnel)</Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              multiline
              placeholder={isCompany ? "Ex : mission annulée, poste pourvu…" : "Ex : indisponibilité, urgence personnelle…"}
              placeholderTextColor={colors.muted}
              style={styles.modalInput}
              testID="cancel-reason-input"
            />
            <View style={styles.modalActions}>
              <Pressable
                onPress={() => setCancelTarget(null)}
                style={[styles.modalBtn, styles.modalBtnSecondary]}
                disabled={cancelling}
              >
                <Text style={styles.modalBtnSecondaryTxt}>Retour</Text>
              </Pressable>
              <Pressable
                onPress={handleCancelBooking}
                style={[styles.modalBtn, styles.modalBtnDanger, cancelling && { opacity: 0.6 }]}
                disabled={cancelling}
                testID="confirm-cancel-btn"
              >
                {cancelling ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.modalBtnDangerTxt}>Confirmer</Text>
                )}
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {toast && (
        <View style={styles.toast} testID="toast">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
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
  earningsCard: {
    backgroundColor: colors.brandPrimary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.lg,
    gap: 4,
  },
  earningsLabel: { color: colors.onBrandPrimary, fontSize: 13, fontWeight: "700", opacity: 0.8 },
  earningsValue: { color: colors.onBrandPrimary, fontSize: 32, fontWeight: "800", marginTop: 2 },
  earningsHint: { color: colors.onBrandPrimary, fontSize: 11, opacity: 0.75, marginTop: 4 },
  earningsRow: { flexDirection: "row", gap: spacing.md, marginTop: spacing.md },
  earningsCol: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.08)",
    borderRadius: radius.md,
    padding: spacing.sm,
  },
  earningsSmallLabel: { color: colors.onBrandPrimary, fontSize: 10, fontWeight: "600", opacity: 0.8 },
  earningsSmallValue: { color: colors.onBrandPrimary, fontSize: 15, fontWeight: "800", marginTop: 2 },
  earningsBreakdown: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  earningsBreakdownTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 12, marginBottom: 4 },
  earningsBreakdownRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  earningsCompany: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  earningsCompanyMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  earningsCompanyAmount: { color: colors.brandPrimary, fontWeight: "800", fontSize: 14 },
  cancelInfo: {
    marginTop: spacing.xs,
    padding: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.error + "10",
    borderWidth: 1,
    borderColor: colors.error + "40",
  },
  cancelInfoLabel: { color: colors.error, fontSize: 12, fontWeight: "700" },
  cancelInfoReason: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: 2 },
  cancelBtn: {
    marginTop: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingVertical: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.error,
    backgroundColor: colors.error + "10",
  },
  cancelBtnTxt: { color: colors.error, fontWeight: "700", fontSize: 13 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  modalTitle: { fontSize: 18, fontWeight: "800", color: colors.onSurface },
  modalSub: { color: colors.muted, fontSize: 13 },
  modalWarning: {
    color: colors.error,
    fontSize: 12,
    backgroundColor: colors.error + "10",
    padding: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.error + "40",
  },
  modalLabel: { color: colors.onSurfaceTertiary, fontSize: 12, marginTop: spacing.sm },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    color: colors.onSurface,
    backgroundColor: colors.surfaceSecondary,
    minHeight: 80,
    textAlignVertical: "top",
  },
  modalActions: { flexDirection: "row", gap: spacing.sm, marginTop: spacing.md },
  modalBtn: { flex: 1, paddingVertical: 12, borderRadius: radius.md, alignItems: "center" },
  modalBtnSecondary: { backgroundColor: colors.surfaceTertiary },
  modalBtnSecondaryTxt: { color: colors.onSurface, fontWeight: "700" },
  modalBtnDanger: { backgroundColor: colors.error },
  modalBtnDangerTxt: { color: "#fff", fontWeight: "700" },
  toast: {
    position: "absolute",
    bottom: 80,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
});
