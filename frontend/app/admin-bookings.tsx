import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Stack, useFocusEffect, router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Booking } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDateRange, formatDateTime } from "@/src/utils/format";

type Status = "all" | "confirmed" | "cancelled" | "completed";

const FILTERS: { key: Status; label: string }[] = [
  { key: "all", label: "Toutes" },
  { key: "confirmed", label: "Confirmées" },
  { key: "cancelled", label: "Annulées" },
  { key: "completed", label: "Terminées" },
];

function statusColor(s: string) {
  if (s === "confirmed") return colors.success;
  if (s === "cancelled") return colors.error;
  if (s === "completed") return colors.brandPrimary;
  return colors.muted;
}

function statusLabel(s: string) {
  const map: Record<string, string> = {
    confirmed: "Confirmée",
    cancelled: "Annulée",
    completed: "Terminée",
    pending: "En attente",
  };
  return map[s] || s;
}

export default function AdminBookingsPage() {
  const [items, setItems] = useState<Booking[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Status>("all");
  const [cancelTarget, setCancelTarget] = useState<Booking | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2200);
  };

  const load = useCallback(async () => {
    try {
      const res = await api<{ items: Booking[] }>("/admin/bookings");
      setItems(res.items);
    } catch (e: any) {
      showToast(e.message || "Erreur de chargement");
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

  const filtered = filter === "all" ? items : items.filter((b) => b.status === filter);

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api(`/admin/bookings/${cancelTarget.id}/cancel`, {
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

  const handleDelete = (b: Booking) => {
    const doDelete = async () => {
      try {
        await api(`/admin/bookings/${b.id}`, { method: "DELETE" });
        await load();
        showToast("Réservation supprimée");
      } catch (e: any) {
        showToast(e.message || "Erreur");
      }
    };
    if (Platform.OS === "web") {
      if (confirm(`Supprimer définitivement la réservation ${b.mission_title} ?`)) doDelete();
      return;
    }
    Alert.alert("Supprimer", `Supprimer définitivement la réservation "${b.mission_title}" ?`, [
      { text: "Annuler", style: "cancel" },
      { text: "Supprimer", style: "destructive", onPress: doDelete },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn} testID="back-btn">
          <Ionicons name="chevron-back" size={22} color={colors.onSurface} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Réservations</Text>
          <Text style={styles.subtitle}>{items.length} au total</Text>
        </View>
      </View>

      <View style={styles.filters}>
        {FILTERS.map((f) => {
          const active = f.key === filter;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[styles.filterChip, active && styles.filterChipActive]}
              testID={`filter-${f.key}`}
            >
              <Text style={[styles.filterTxt, active && styles.filterTxtActive]}>{f.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {loading ? (
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xl }} />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(b) => b.id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                load();
              }}
            />
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="calendar-outline" size={40} color={colors.muted} />
              <Text style={styles.emptyTxt}>Aucune réservation</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View style={styles.card} testID={`admin-booking-${item.id}`}>
              <View style={styles.cardTop}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {item.mission_title}
                </Text>
                <View style={[styles.badge, { backgroundColor: statusColor(item.status) + "22" }]}>
                  <View style={[styles.dot, { backgroundColor: statusColor(item.status) }]} />
                  <Text style={[styles.badgeTxt, { color: statusColor(item.status) }]}>
                    {statusLabel(item.status)}
                  </Text>
                </View>
              </View>

              <View style={styles.metaRow}>
                <Ionicons name="business-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.company_name || "—"}</Text>
              </View>
              <View style={styles.metaRow}>
                <Ionicons name="person-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>{item.candidate_name || "—"}</Text>
              </View>
              <View style={styles.metaRow}>
                <Ionicons name="time-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>
                  {formatDateRange(item.start_date, item.end_date)}
                </Text>
              </View>
              <View style={styles.metaRow}>
                <Ionicons name="location-outline" size={14} color={colors.muted} />
                <Text style={styles.metaTxt}>
                  {item.location} · {item.hourly_rate.toFixed(2)} €/h
                </Text>
              </View>

              {item.status === "cancelled" && (
                <View style={styles.cancelInfo}>
                  <Text style={styles.cancelInfoLabel}>
                    Annulée
                    {item.cancelled_by_role ? ` par ${labelRole(item.cancelled_by_role)}` : ""}
                    {item.cancelled_at ? ` · ${formatDateTime(item.cancelled_at)}` : ""}
                  </Text>
                  {item.cancel_reason ? (
                    <Text style={styles.cancelInfoReason}>Motif : {item.cancel_reason}</Text>
                  ) : null}
                </View>
              )}

              <View style={styles.actions}>
                {item.status === "confirmed" && (
                  <Pressable
                    onPress={() => {
                      setCancelReason("");
                      setCancelTarget(item);
                    }}
                    style={[styles.actionBtn, styles.cancelBtn]}
                    testID={`cancel-booking-${item.id}`}
                  >
                    <Ionicons name="close-circle-outline" size={16} color={colors.error} />
                    <Text style={styles.cancelBtnTxt}>Annuler</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={() => handleDelete(item)}
                  style={[styles.actionBtn, styles.deleteBtn]}
                  testID={`delete-booking-${item.id}`}
                >
                  <Ionicons name="trash-outline" size={16} color={colors.error} />
                  <Text style={styles.deleteBtnTxt}>Supprimer</Text>
                </Pressable>
              </View>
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
              {cancelTarget?.mission_title} — {cancelTarget?.candidate_name || "—"}
            </Text>
            <Text style={styles.modalLabel}>Motif (optionnel)</Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              multiline
              placeholder="Ex : mission annulée par l'entreprise, absence prolongée…"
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
                <Text style={styles.modalBtnSecondaryTxt}>Fermer</Text>
              </Pressable>
              <Pressable
                onPress={handleCancel}
                style={[styles.modalBtn, styles.modalBtnDanger, cancelling && { opacity: 0.6 }]}
                disabled={cancelling}
                testID="confirm-cancel-btn"
              >
                {cancelling ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.modalBtnDangerTxt}>Confirmer l&apos;annulation</Text>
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

function labelRole(r: string) {
  if (r === "admin") return "l'admin";
  if (r === "company") return "l'entreprise";
  if (r === "candidate") return "l'intérimaire";
  return r;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  header: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
  },
  backBtn: { padding: 6, borderRadius: radius.md },
  title: { fontSize: 22, fontWeight: "700", color: colors.onSurface },
  subtitle: { fontSize: 12, color: colors.muted, marginTop: 2 },
  filters: {
    flexDirection: "row",
    gap: spacing.xs,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    flexWrap: "wrap",
  },
  filterChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  filterChipActive: { backgroundColor: colors.brandPrimary, borderColor: colors.brandPrimary },
  filterTxt: { color: colors.onSurfaceTertiary, fontSize: 12, fontWeight: "700" },
  filterTxtActive: { color: colors.onBrandPrimary },
  list: { padding: spacing.lg, gap: spacing.md, paddingBottom: spacing.xxxl },
  empty: { alignItems: "center", padding: spacing.xxl, gap: spacing.sm },
  emptyTxt: { color: colors.muted, fontSize: 13 },
  card: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: spacing.sm },
  cardTitle: { flex: 1, color: colors.onSurface, fontWeight: "700", fontSize: 15 },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  badgeTxt: { fontSize: 11, fontWeight: "700" },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  metaTxt: { color: colors.onSurfaceTertiary, fontSize: 13 },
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
  actions: { flexDirection: "row", gap: spacing.xs, marginTop: spacing.sm, flexWrap: "wrap" },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  cancelBtn: { borderColor: colors.error, backgroundColor: colors.error + "10" },
  cancelBtnTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
  deleteBtn: { borderColor: colors.error, backgroundColor: "transparent" },
  deleteBtnTxt: { color: colors.error, fontWeight: "700", fontSize: 12 },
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
    bottom: 30,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
});
